import assert from "node:assert/strict";
import test from "node:test";
import { findHomeRequestForm } from "../src/lib/home-catalog";

const catalog = [
  { id: "access", name: "Office access", purpose: "Request an office badge." },
  { id: "leave", name: "Leave request", purpose: "Request time away from work." },
  { id: "parking", name: "Parking permit", purpose: "Apply for a permit using your building badge." },
];

test("form discovery uses titles and purposes, with title matches ranked higher", () => {
  assert.deepEqual(findHomeRequestForm("I need a badge for the office", catalog).links.map(({ id }) => id), ["access", "parking"]);
  assert.deepEqual(findHomeRequestForm("I would like to submit a leave request", catalog).links.map(({ id }) => id), ["leave"]);
  assert.deepEqual(findHomeRequestForm("I need reimbursement", catalog).links, []);
});

test("the catalog can list published forms and points status questions to the work queue", () => {
  assert.equal(findHomeRequestForm("Which apps are available?", catalog).links.length, 3);
  assert.equal(findHomeRequestForm("What’s the status of my leave request?", catalog).showWorkQueue, true);
  assert.match(findHomeRequestForm("I need leave", []).answer, /no published request forms yet/i);
});
