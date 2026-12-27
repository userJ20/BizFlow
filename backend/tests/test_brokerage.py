import uuid

URL = "/api/finance"
B = f"{URL}/brokerage"


def new_id():
    return str(uuid.uuid4())


def account(c, name="Cash", kind="cash"):
    return c.post(f"{URL}/accounts", json={"name": name, "kind": kind}).json()["id"]


def deal(c, **kw):
    body = {
        "deal_date": "2026-03-01", "buyer": "Buyer Co", "seller": "Seller Co", "deal_value": "100000",
        "legs": [{"payer": "buyer", "percent": "1"}, {"payer": "seller", "fixed": "500", "terms_days": 10}],
        **kw,
    }
    r = c.post(f"{B}/deals", json=body)
    assert r.status_code == 201, r.text
    return r.json()


def receive(c, leg_id, acc, amount, method="cash"):
    return c.post(f"{URL}/obligations/{leg_id}/payments", json={
        "id": new_id(), "account_id": acc, "amount": str(amount), "paid_on": "2026-03-05", "method": method})


def test_two_independent_legs_with_routes(world):
    c = world.client
    d = deal(c)
    buyer, seller = d["legs"]
    assert d["reference"] == "BRK-0001"
    assert (buyer["leg"], float(buyer["amount"]), buyer["route"]) == ("buyer", 1000.0, "customer_to_owner")
    assert (seller["leg"], float(seller["amount"]), seller["route"]) == ("seller", 500.0, "supplier_to_owner")
    assert seller["due_date"] == "2026-03-11" and buyer["due_date"] == "2026-03-01"
    assert float(d["earned"]) == 1500 and float(d["outstanding"]) == 1500
    # second deal gets the next reference
    assert deal(c)["reference"] == "BRK-0002"


def test_partial_receipts_are_independent_and_hit_the_cash_book(world):
    c = world.client
    cash = account(c)
    d = deal(c)
    buyer, seller = d["legs"]
    assert receive(c, buyer["id"], cash, 400).status_code == 200
    assert receive(c, seller["id"], cash, 500).status_code == 200
    got = c.get(f"{B}/deals/{d['id']}").json()
    b, s = got["legs"]
    assert (b["status"], float(b["outstanding"])) == ("partial", 600.0)
    assert (s["status"], float(s["outstanding"])) == ("paid", 0.0)
    assert float(got["received"]) == 900 and float(got["outstanding"]) == 600
    assert float(c.get(f"{URL}/accounts/{cash}/book").json()["closing"]) == 900
    # overpaying a leg is still blocked
    assert receive(c, b["id"], cash, 700).status_code == 422


def test_route_must_match_payer_and_one_leg_per_side(world):
    c = world.client
    base = {"deal_date": "2026-03-01", "buyer": "A", "seller": "B", "deal_value": "1000"}
    bad_route = {**base, "legs": [{"payer": "buyer", "percent": "1", "route": "supplier_to_owner"}]}
    assert c.post(f"{B}/deals", json=bad_route).status_code == 422
    twice = {**base, "legs": [{"payer": "buyer", "percent": "1"}, {"payer": "buyer", "fixed": "5"}]}
    assert c.post(f"{B}/deals", json=twice).status_code == 422
    both = {**base, "legs": [{"payer": "buyer", "percent": "1", "fixed": "5"}]}
    assert c.post(f"{B}/deals", json=both).status_code == 422
    assert c.post(f"{B}/deals", json={**base, "legs": []}).status_code == 422
    via = {**base, "legs": [{"payer": "buyer", "percent": "1", "route": "customer_to_supplier"}]}
    assert c.post(f"{B}/deals", json=via).json()["legs"][0]["route"] == "customer_to_supplier"


def test_retry_with_same_id_does_not_duplicate(world):
    c = world.client
    did = new_id()
    first = deal(c, id=did)
    again = deal(c, id=did)
    assert first["id"] == again["id"] == did
    assert len(c.get(f"{B}/deals").json()) == 1
    assert c.post(f"{B}/deals", json={"id": did, "deal_date": "2026-03-01", "buyer": "A", "seller": "B",
                  "deal_value": "5", "legs": [{"payer": "buyer", "fixed": "1"}]}).status_code == 409


def test_reference_must_be_unique(world):
    c = world.client
    deal(c, reference="D-1")
    r = c.post(f"{B}/deals", json={"reference": "D-1", "deal_date": "2026-03-01", "buyer": "A", "seller": "B",
               "deal_value": "5", "legs": [{"payer": "buyer", "fixed": "1"}]})
    assert r.status_code == 409


def test_cancel_removes_deal_from_every_total(world):
    c = world.client
    d = deal(c)
    assert float(c.get(f"{URL}/summary").json()["brokerage"]["earned"]) == 1500
    r = c.post(f"{B}/deals/{d['id']}/cancel", json={"reason": "Entered twice"})
    assert r.status_code == 200 and r.json()["status"] == "cancelled" and float(r.json()["earned"]) == 0
    assert c.post(f"{B}/deals/{d['id']}/cancel", json={"reason": "again"}).status_code == 409
    s = c.get(f"{URL}/summary").json()
    assert float(s["brokerage"]["earned"]) == 0 and float(s["receivable"]["outstanding"]) == 0
    assert c.get(f"{URL}/obligations").json() == []
    assert len(c.get(f"{URL}/obligations?include_cancelled=true").json()) == 2
    assert c.get(f"{B}/deals").json() == []
    assert len(c.get(f"{B}/deals?state=cancelled").json()) == 1
    # a cancelled leg cannot take payments or changes
    leg = d["legs"][0]["id"]
    assert receive(c, leg, account(c), 10).status_code == 409
    assert c.post(f"{URL}/obligations/{leg}/due-date", json={"new_due_date": "2027-01-01"}).status_code == 409
    assert float(c.get(f"{B}/report").json()["earned"]) == 0


def test_cannot_cancel_after_receipt_but_can_waive(world):
    c = world.client
    cash = account(c)
    d = deal(c)
    buyer = d["legs"][0]
    receive(c, buyer["id"], cash, 300)
    assert c.post(f"{B}/deals/{d['id']}/cancel", json={"reason": "x"}).status_code == 409
    leg_url = f"{URL}/obligations/{buyer['id']}/amount"
    assert c.post(leg_url, json={"new_amount": "200", "reason": "Too low"}).status_code == 422  # below paid
    r = c.post(leg_url, json={"new_amount": "300", "reason": "Waived balance as a favour"})
    assert r.status_code == 200 and r.json()["status"] == "paid"
    assert c.post(leg_url, json={"new_amount": "300", "reason": "same"}).status_code == 422
    h = c.get(f"{URL}/obligations/{buyer['id']}/history").json()
    assert [(float(a["old_amount"]), float(a["new_amount"])) for a in h["amount_changes"]] == [(1000.0, 300.0)]


def test_report_earned_received_and_due(world):
    c = world.client
    cash = account(c)
    d1 = deal(c)
    deal(c, deal_date="2026-04-10", legs=[{"payer": "seller", "fixed": "250", "route": "supplier_to_customer"}])
    receive(c, d1["legs"][0]["id"], cash, 1000)
    r = c.get(f"{B}/report").json()
    assert (float(r["earned"]), float(r["received_to_date"]), float(r["outstanding"])) == (1750.0, 1000.0, 750.0)
    assert float(r["overdue"]) == 750.0  # both open legs are long past their due dates
    routes = {x["route"]: x for x in r["by_route"]}
    assert float(routes["customer_to_owner"]["received"]) == 1000
    assert float(routes["supplier_to_customer"]["earned"]) == 250
    # period filter looks at deal dates for earned, and receipt dates for received_in_period
    march = c.get(f"{B}/report?from=2026-03-01&to=2026-03-31").json()
    assert float(march["earned"]) == 1500 and len(march["deals"]) == 1
    assert float(march["received_in_period"]) == 1000
    april = c.get(f"{B}/report?from=2026-04-01&to=2026-04-30").json()
    assert float(april["earned"]) == 250 and float(april["received_in_period"]) == 0
    assert c.get(f"{B}/report?from=2026-05-01&to=2026-04-01").status_code == 422


def test_single_fee_endpoint_still_creates_a_deal(world):
    c = world.client
    leg = c.post(B, json={"buyer": "A", "seller": "B", "deal_value": "50000", "fixed": "500",
                          "payer": "seller", "deal_date": "2026-03-01", "terms_days": 10}).json()
    assert leg["deal_id"] and leg["leg"] == "seller" and leg["party_name"] == "B"
    assert len(c.get(f"{B}/deals").json()) == 1


def test_deals_are_private_to_their_owner(world):
    c = world.client
    d = deal(c)
    world.sign_in(world.add_owner("other"))
    assert c.get(f"{B}/deals").json() == []
    assert c.get(f"{B}/deals/{d['id']}").status_code == 404
    assert c.post(f"{B}/deals/{d['id']}/cancel", json={"reason": "x"}).status_code == 404
    assert float(c.get(f"{B}/report").json()["earned"]) == 0


def test_linked_customer_and_supplier_get_the_brokerage_in_balances_and_ledgers(world):
    from sqlalchemy.orm import Session
    from app.models.customer import Customer
    from app.models.supplier import Supplier

    c = world.client
    cid, sid = uuid.uuid4(), uuid.uuid4()
    with Session(world.engine) as s:
        from app.main import app
        from app.modules.auth.dependencies import get_current_owner
        oid = app.dependency_overrides[get_current_owner]().id
        s.add(Customer(id=cid, owner_id=oid, name="Linked Buyer"))
        s.add(Supplier(id=sid, owner_id=oid, name="Linked Seller"))
        s.commit()

    d = deal(c, buyer="typed name is ignored", seller="so is this",
             buyer_customer_id=str(cid), seller_supplier_id=str(sid))
    assert (d["buyer"], d["seller"]) == ("Linked Buyer", "Linked Seller")
    bal = {b["kind"]: b for b in c.get(f"{URL}/balances").json()}
    assert float(bal["customer"]["receivable"]) == 1000 and float(bal["supplier"]["receivable"]) == 500
    led = c.get(f"{URL}/ledger/customer/{cid}").json()
    assert float(led["balance"]) == 1000 and led["entries"][0]["source"] == "brokerage"
    # cancelling clears the party balances again
    c.post(f"{B}/deals/{d['id']}/cancel", json={"reason": "test"})
    assert c.get(f"{URL}/balances").json() == []
    # another owner's party cannot be linked
    world.sign_in(world.add_owner("other"))
    r = c.post(f"{B}/deals", json={"deal_date": "2026-03-01", "buyer": "x", "seller": "y", "deal_value": "10",
               "buyer_customer_id": str(cid), "legs": [{"payer": "buyer", "fixed": "1"}]})
    assert r.status_code == 404
