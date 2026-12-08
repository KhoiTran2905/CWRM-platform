import assert from "node:assert/strict";
import test from "node:test";
import { raciPayload } from "./validation";
const id="22222222-2222-4222-8222-222222222222";
test("RACI workflow requires a real positive version and rejects unknown payload keys",()=>{
 for(const b of [{expectedVersion:0},{expectedVersion:1.5},{expectedVersion:1,role:"MANAGER"}])assert.throws(()=>raciPayload("start",b));
 assert.deepEqual(raciPayload("start",{expectedVersion:3}),{expectedVersion:3});
});
test("Checklist create is not versioned and trims 240 Unicode code points",()=>{
 assert.equal((raciPayload("checklist-create",{title:" 😀".trim().repeat(240)}).title as string).length,480);
 assert.throws(()=>raciPayload("checklist-create",{title:"😀".repeat(241)}));
 assert.throws(()=>raciPayload("checklist-create",{title:"a",expectedVersion:1}));
});
test("Checklist item patch/delete use item version and strict booleans",()=>{
 assert.deepEqual(raciPayload("checklist-update",{expectedVersion:7,isDone:false}),{expectedVersion:7,isDone:false});
 assert.throws(()=>raciPayload("checklist-update",{expectedVersion:7,isDone:"false"}));
 assert.deepEqual(raciPayload("checklist-delete",{expectedVersion:8}),{expectedVersion:8});
});
test("Confirm/unconfirm require Assignment version",()=>{
 assert.deepEqual(raciPayload("confirm",{expectedVersion:4}),{expectedVersion:4});
 assert.throws(()=>raciPayload("unconfirm",{}));
});
test("Return requires selected unique assignment IDs, reason and integer progress 0..99",()=>{
 const b={expectedVersion:4,reason:" Bổ sung nội dung ",progress:0,reworkAssignmentIds:[id]};
 assert.equal(raciPayload("return",b).reason,"Bổ sung nội dung");
 for(const patch of [{progress:100},{progress:0.5},{progress:""},{reason:" "},{reworkAssignmentIds:[]},{reworkAssignmentIds:[id,id]}])assert.throws(()=>raciPayload("return",{...b,...patch}));
});
test("Submit result omission retains existing value, explicit null/blank and unsafe URL fail",()=>{
 assert.deepEqual(raciPayload("submit-review",{expectedVersion:4}),{expectedVersion:4});
 for(const b of [{resultText:null},{resultText:" "},{resultUrl:"javascript:alert(1)"}])assert.throws(()=>raciPayload("submit-review",{expectedVersion:4,...b}));
 assert.equal(raciPayload("submit-review",{expectedVersion:4,resultUrl:" https://example.com/result "}).resultUrl,"https://example.com/result");
});
test("C/I replacement permits empty sets and rejects duplicates",()=>{
 assert.deepEqual(raciPayload("contacts",{expectedVersion:1,consultantUserIds:[],informedUserIds:[]}),{expectedVersion:1,consultantUserIds:[],informedUserIds:[]});
 assert.throws(()=>raciPayload("contacts",{expectedVersion:1,consultantUserIds:[id,id],informedUserIds:[]}));
});
test("Transfer A requires target UUID and reason",()=>{
 assert.throws(()=>raciPayload("accountable",{expectedVersion:1,newAccountableUserId:"other",reason:"a"}));
 assert.equal(raciPayload("accountable",{expectedVersion:1,newAccountableUserId:id,reason:" Bàn giao "}).reason,"Bàn giao");
});
