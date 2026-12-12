import assert from "node:assert/strict";
import test from "node:test";
import { allowsWebMutation } from "../src/lib/web-origin";

test("web mutations use the browser host and reject other origins", () => {
  function request(origin: string, site = "same-origin") {
    return new Request("http://localhost:3000/api/admin/table-policy", {
      method: "POST",
      headers: { host: "127.0.0.1:3000", origin, "sec-fetch-site": site },
    });
  }
  assert.equal(allowsWebMutation(request("http://127.0.0.1:3000"), ""), true);
  assert.equal(allowsWebMutation(request("http://localhost:3000"), ""), false);
  assert.equal(allowsWebMutation(request("http://127.0.0.1:3000", "same-site"), ""), false);
  assert.equal(allowsWebMutation(request("http://127.0.0.1:3000"), "https://workspace.example"), false);
  assert.equal(allowsWebMutation(request("https://workspace.example"), "https://workspace.example"), true);
});
