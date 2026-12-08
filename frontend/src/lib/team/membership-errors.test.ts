import assert from "node:assert/strict";
import test from "node:test";
import { membershipFailure } from "./membership-errors";
const id="22222222-2222-4222-8222-222222222222";
test("Membership last-R error preserves valid unique task links",()=>{
 const result=membershipFailure({code:"RESPONSIBILITY_REQUIRED",details:{lastResponsibleTaskIds:[id,id,"https://untrusted.invalid",1]}});
 assert.deepEqual(result.taskIds,[id]);assert.ok(result.message.includes("người thực hiện cuối cùng"));
});
test("Membership Review error uses taskIds and stays distinct from other validation",()=>{
 const result=membershipFailure({code:"ASSIGNMENT_CHANGE_NOT_ALLOWED_IN_REVIEW",details:{taskIds:[id]}});
 assert.deepEqual(result.taskIds,[id]);assert.ok(result.message.includes("chờ nghiệm thu"));
 assert.deepEqual(membershipFailure({code:"OTHER",details:{taskIds:[id]}}).taskIds,[]);
});
