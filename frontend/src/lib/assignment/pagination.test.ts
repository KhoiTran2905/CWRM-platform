import assert from "node:assert/strict";
import test from "node:test";
import { collectComplete, validatePage } from "./pagination";
import { TaskApiError } from "@/lib/task/errors";

test("pagination: loads the pending decision on page two instead of silently stopping at 100", async () => {
  const calls: number[] = [];
  const data = await collectComplete<{id: string}> (async (page, pageSize) => {
    calls.push(page);
    return {page, pageSize, total:101, items: Array.from({length:page === 1 ? 100 : 1}, (_, i) => ({id:String((page-1)*pageSize+i)}))};
  });
  assert.equal(data.items.length,101);
  assert.equal(data.items[100].id,"100");
  assert.deepEqual(calls,[1,2]);
});
test("pagination: metadata missing, wrong page/size, short page and non-list response fail closed", () => {
  const good = {page:1,pageSize:2,total:3,items:[{id:"1"},{id:"2"}]};
  for (const raw of [null, {}, {...good,page:undefined}, {...good,page:2}, {...good,pageSize:1}, {...good,total:-1}, {...good,items:[{id:"1"}]}, {...good,items:null}]) {
    assert.throws(() => validatePage(raw,1,2), (error) => error instanceof TaskApiError && error.code === "INVALID_API_RESPONSE");
  }
});
test("pagination: second page error never returns partial success", async () => {
  await assert.rejects(collectComplete(async (page,pageSize) => {
    if(page===2) throw new Error("page two failed");
    return {page,pageSize,total:3,items:[{id:"1"},{id:"2"}]};
  },2), /page two failed/);
});
test("pagination: changing totals, overlapping pages and safety limit are rejected", async () => {
  for (const mode of ["total","duplicate","limit"]) {
    await assert.rejects(collectComplete(async (page,pageSize) => ({page,pageSize,total:mode==="total" && page===2 ? 4 : 3,
      items:page===1 ? [{id:"1"},{id:"2"}] : [{id:mode==="duplicate" ? "2" : "3"}]}),2,mode==="limit" ? 1 : 3));
  }
});
test("pagination: empty valid page remains empty and keeps total zero", async () => {
  assert.deepEqual(await collectComplete(async(page,pageSize)=>({page,pageSize,total:0,items:[]})),{items:[],total:0});
});
