import assert from "node:assert/strict";
import test from "node:test";
import { serializeCsv } from "./csv.ts";

test("serializes quoted values and neutralizes spreadsheet formulas", () => {
  const csv = serializeCsv(["Name", "Value"], [["A, B", "=SUM(1,2)"], ["line\"break", "-10"]]);
  assert.equal(csv, '"Name","Value"\r\n"A, B","\'=SUM(1,2)"\r\n"line""break","\'-10"');
});

test("preserves every input row without truncation", () => {
  const rows = Array.from({ length: 2500 }, (_, index) => [`row-${index}`, index]);
  const csv = serializeCsv(["id", "number"], rows);
  assert.equal(csv.split("\r\n").length, 2501);
  assert.match(csv, /"row-2499","2499"$/);
});
