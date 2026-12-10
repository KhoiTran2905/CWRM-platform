import assert from "node:assert/strict";
import test from "node:test";
import {
  validateTaskCreateInput,
  validateTaskUpdateInput,
} from "@/lib/task/validation";
import {
  prepareCreateTaskPayload,
  prepareUpdateTaskPayload,
} from "./task-action-payload";

const VALID_UUID_1 = "11111111-1111-4111-8111-111111111111";
const VALID_UUID_2 = "22222222-2222-4222-8222-222222222222";
const VALID_UUID_3 = "33333333-3333-4333-8333-333333333333";

function baseCreateForm(overrides: Record<string, string | null> = {}): FormData {
  const fd = new FormData();
  const entries: Record<string, string | null> = {
    teamId: VALID_UUID_1,
    accountableUserId: VALID_UUID_2,
    title: "Kiểm thử C34-08",
    priority: "MEDIUM",
    deadlineAt: "2027-01-01T03:30:00.000Z",
    deadlineType: "FLEXIBLE",
    assignmentMode: "DIRECT",
    requiredPeople: "1",
    ...overrides,
  };
  for (const [k, v] of Object.entries(entries)) {
    if (v !== null) fd.set(k, v);
  }
  return fd;
}

function baseUpdateForm(overrides: Record<string, string | null> = {}): FormData {
  const fd = new FormData();
  const entries: Record<string, string | null> = {
    expectedVersion: "2",
    title: "Kiểm thử cập nhật C34-08",
    priority: "MEDIUM",
    deadlineAt: "2027-01-01T03:30:00.000Z",
    initialDeadlineAt: "2027-01-01T03:30:00.000Z",
    deadlineType: "FLEXIBLE",
    ...overrides,
  };
  for (const [k, v] of Object.entries(entries)) {
    if (v !== null) fd.set(k, v);
  }
  return fd;
}

test("C34-08 Create: description 10.000 emoji được nhận, 10.001 bị từ chối", () => {
  const exact10k = "🚀".repeat(10000);
  const okRes = prepareCreateTaskPayload(baseCreateForm({ description: exact10k }));
  assert.equal(okRes.ok, true);
  if (okRes.ok) {
    assert.equal(okRes.input.description, exact10k);
    assert.equal(validateTaskCreateInput(okRes.input).ok, true);
  }

  const over10k = "🚀".repeat(10001);
  const failRes = prepareCreateTaskPayload(baseCreateForm({ description: over10k }));
  assert.equal(failRes.ok, false);
  if (!failRes.ok) {
    assert.ok(failRes.fields.description?.length);
  }
});

test("C34-08 Create & Patch: giữ nguyên khoảng trắng đầu/cuối, xuống dòng và chuỗi chỉ khoảng trắng", () => {
  const padded = "  dòng 1\n  dòng 2  ";
  const createPadded = prepareCreateTaskPayload(baseCreateForm({ description: padded }));
  assert.equal(createPadded.ok, true);
  if (createPadded.ok) {
    assert.equal(createPadded.input.description, padded);
  }

  const whitespaceOnly = "   \n  \t ";
  const createWs = prepareCreateTaskPayload(baseCreateForm({ description: whitespaceOnly }));
  assert.equal(createWs.ok, true);
  if (createWs.ok) {
    assert.equal(createWs.input.description, whitespaceOnly);
  }

  const updateWs = prepareUpdateTaskPayload(baseUpdateForm({ description: whitespaceOnly }));
  assert.equal(updateWs.ok, true);
  if (updateWs.ok) {
    assert.equal(updateWs.input.description, whitespaceOnly);
    assert.equal(validateTaskUpdateInput(updateWs.input).ok, true);
  }
});

test("C34-08 Create: ô description trống hoặc omitted vẫn bỏ qua trường description", () => {
  const emptyCreate = prepareCreateTaskPayload(baseCreateForm({ description: "" }));
  assert.equal(emptyCreate.ok, true);
  if (emptyCreate.ok) {
    assert.equal("description" in emptyCreate.input, false);
    assert.equal(validateTaskCreateInput(emptyCreate.input).ok, true);
  }

  const omittedCreate = prepareCreateTaskPayload(baseCreateForm({ description: null }));
  assert.equal(omittedCreate.ok, true);
  if (omittedCreate.ok) {
    assert.equal("description" in omittedCreate.input, false);
  }
});

test("C34-08 Patch: xóa hết description gửi null, omitted giữ undefined, sửa trường khác không đổi description", () => {
  const cleared = prepareUpdateTaskPayload(baseUpdateForm({ description: "" }));
  assert.equal(cleared.ok, true);
  if (cleared.ok) {
    assert.equal(cleared.input.description, null);
    const validated = validateTaskUpdateInput(cleared.input);
    assert.equal(validated.ok, true);
    if (validated.ok) assert.equal(validated.value.description, null);
  }

  const omitted = prepareUpdateTaskPayload(baseUpdateForm({ description: null }));
  assert.equal(omitted.ok, true);
  if (omitted.ok) {
    assert.equal("description" in omitted.input, false);
    const validated = validateTaskUpdateInput(omitted.input);
    assert.equal(validated.ok, true);
    if (validated.ok) assert.equal("description" in validated.value, false);
  }

  // Sửa priority khi description có khoảng trắng đầu/cuối -> description giữ nguyên
  const savedDesc = "  mô tả giữ nguyên  ";
  const editPriority = prepareUpdateTaskPayload(
    baseUpdateForm({ priority: "HIGH", description: savedDesc }),
  );
  assert.equal(editPriority.ok, true);
  if (editPriority.ok) {
    assert.equal(editPriority.input.priority, "HIGH");
    assert.equal(editPriority.input.description, savedDesc);
  }
});

test("C34-08 Patch: description 10.000 được nhận, 10.001 bị từ chối", () => {
  const okRes = prepareUpdateTaskPayload(baseUpdateForm({ description: "a".repeat(10000) }));
  assert.equal(okRes.ok, true);

  const failRes = prepareUpdateTaskPayload(baseUpdateForm({ description: "a".repeat(10001) }));
  assert.equal(failRes.ok, false);
  if (!failRes.ok) {
    assert.ok(failRes.fields.description?.length);
  }
});

test("C34-08 Reason: trim trước khi kiểm độ dài và gửi; 2.000 emoji hợp lệ, 2.001 bị từ chối", () => {
  const reason2kPadded = `   ${"🎯".repeat(2000)}   `;
  const okRes = prepareUpdateTaskPayload(baseUpdateForm({ reason: reason2kPadded }));
  assert.equal(okRes.ok, true);
  if (okRes.ok) {
    assert.equal(okRes.input.reason, "🎯".repeat(2000));
    assert.equal(validateTaskUpdateInput(okRes.input).ok, true);
  }

  const reason2001 = `  ${"🎯".repeat(2001)}  `;
  const failRes = prepareUpdateTaskPayload(baseUpdateForm({ reason: reason2001 }));
  assert.equal(failRes.ok, false);
  if (!failRes.ok) {
    assert.ok(failRes.fields.reason?.length);
  }
});

test("C34-08 Reason: reason chỉ có khoảng trắng không được gửi lên payload", () => {
  const wsReason = prepareUpdateTaskPayload(baseUpdateForm({ reason: "   \t\n  " }));
  assert.equal(wsReason.ok, true);
  if (wsReason.ok) {
    assert.equal("reason" in wsReason.input, false);
  }

  // Lớp validation cũng chặn reason trắng nếu được truyền trực tiếp
  const direct = validateTaskUpdateInput({ expectedVersion: 2, reason: "   " });
  assert.equal(direct.ok, false);
  if (!direct.ok) {
    assert.ok(direct.fields.reason?.length);
  }
});

async function submitMultipart(form: FormData): Promise<FormData> {
  return new Request("http://localhost/task-form-test", {
    method: "POST",
    body: form,
  }).formData();
}

function setText(form: FormData, name: string, value: string): void {
  form.set(name, value);
  form.set(`${name}Json`, JSON.stringify(value));
}

test("C34-08 multipart: Create/Patch nhận đúng 10.000 ký tự có LF, không bị CRLF đẩy quá biên", async () => {
  const description = `${"😀".repeat(9998)}\nb`;
  for (const [form, prepare, validate] of [
    [baseCreateForm(), prepareCreateTaskPayload, validateTaskCreateInput],
    [baseUpdateForm(), prepareUpdateTaskPayload, validateTaskUpdateInput],
  ] as const) {
    setText(form, "description", description);
    const submitted = await submitMultipart(form);
    assert.equal(Array.from(submitted.get("description") as string).length, 10001);
    const prepared = prepare(submitted);
    assert.equal(prepared.ok, true);
    if (prepared.ok) {
      assert.equal(prepared.input.description, description);
      const validated = validate(prepared.input);
      assert.equal(validated.ok, true);
      if (validated.ok) assert.equal(validated.value.description, description);
    }
  }
});

test("C34-08 multipart: description có LF vượt 10.000 bị từ chối cả Create/Patch", async () => {
  for (const [form, prepare] of [
    [baseCreateForm(), prepareCreateTaskPayload],
    [baseUpdateForm(), prepareUpdateTaskPayload],
  ] as const) {
    setText(form, "description", `${"😀".repeat(9999)}\nb`);
    const result = prepare(await submitMultipart(form));
    assert.equal(result.ok, false);
    if (!result.ok) assert.ok(result.fields.description);
  }
});

test("C34-08 multipart: reason 2.000 sau trim có LF được nhận, 2.001 bị từ chối", async () => {
  for (const [length, expectedOk] of [[2000, true], [2001, false]] as const) {
    const reason = `${"🎯".repeat(length - 2)}\nb`;
    const form = baseUpdateForm();
    setText(form, "reason", `  ${reason}  `);
    const result = prepareUpdateTaskPayload(await submitMultipart(form));
    assert.equal(result.ok, expectedOk);
    if (result.ok) {
      assert.equal(result.input.reason, reason);
      const validated = validateTaskUpdateInput(result.input);
      assert.equal(validated.ok, true);
      if (validated.ok) assert.equal(validated.value.reason, reason);
    } else {
      assert.ok(result.fields.reason);
    }
  }
});

test("C34-08 multipart: sửa priority giữ nguyên description LF/CRLF cũ, khoảng trắng và ký tự JSON", async () => {
  for (const description of [
    '  LF: "quoted" \\ path\n  next\t  ',
    '  CRLF: "quoted" \\ path\r\n  next\t  ',
    "  \n\t  ",
  ]) {
    const form = baseUpdateForm({ priority: "HIGH" });
    setText(form, "description", description);
    const result = prepareUpdateTaskPayload(await submitMultipart(form));
    assert.equal(result.ok, true);
    if (result.ok) {
      assert.equal(result.input.priority, "HIGH");
      assert.equal(result.input.description, description);
    }
  }
});

test("C34-08 multipart: description trống vẫn optional khi Create và null khi Patch", async () => {
  const createForm = baseCreateForm();
  setText(createForm, "description", "");
  const create = prepareCreateTaskPayload(await submitMultipart(createForm));
  assert.equal(create.ok, true);
  if (create.ok) assert.equal("description" in create.input, false);
  const updateForm = baseUpdateForm();
  setText(updateForm, "description", "");
  const update = prepareUpdateTaskPayload(await submitMultipart(updateForm));
  assert.equal(update.ok, true);
  if (update.ok) assert.equal(update.input.description, null);
});

test("C34-08 multipart: envelope sai kiểu hoặc JSON hỏng báo lỗi đúng trường", async () => {
  for (const field of ["description", "reason"]) {
    for (const value of ["{", "null", "[]", "123"]) {
      const form = baseUpdateForm({ [field]: "fallback must not be used" });
      form.set(`${field}Json`, value);
      const result = prepareUpdateTaskPayload(await submitMultipart(form));
      assert.equal(result.ok, false);
      if (!result.ok) assert.ok(result.fields[field]);
    }
  }
});

test("CWRM-45 Create: milestoneId rỗng/omitted bị bỏ, UUID được chọn thì gửi lên", () => {
  const omitted = prepareCreateTaskPayload(baseCreateForm());
  assert.equal(omitted.ok, true);
  if (omitted.ok) {
    assert.equal("milestoneId" in omitted.input, false);
    assert.equal(validateTaskCreateInput(omitted.input).ok, true);
  }

  const empty = prepareCreateTaskPayload(baseCreateForm({ milestoneId: "" }));
  assert.equal(empty.ok, true);
  if (empty.ok) assert.equal("milestoneId" in empty.input, false);

  const selected = prepareCreateTaskPayload(
    baseCreateForm({ milestoneId: VALID_UUID_3 }),
  );
  assert.equal(selected.ok, true);
  if (selected.ok) {
    assert.equal(selected.input.milestoneId, VALID_UUID_3);
    assert.equal(validateTaskCreateInput(selected.input).ok, true);
  }
});

test("CWRM-45 Patch: milestone không đổi thì bỏ, xóa rõ ràng gửi null, đổi mới gửi ID mới", () => {
  const unchanged = prepareUpdateTaskPayload(
    baseUpdateForm({
      milestoneId: VALID_UUID_3,
      initialMilestoneId: VALID_UUID_3,
    }),
  );
  assert.equal(unchanged.ok, true);
  if (unchanged.ok) {
    assert.equal("milestoneId" in unchanged.input, false);
    assert.equal(validateTaskUpdateInput(unchanged.input).ok, true);
  }

  const cleared = prepareUpdateTaskPayload(
    baseUpdateForm({ milestoneId: "", initialMilestoneId: VALID_UUID_3 }),
  );
  assert.equal(cleared.ok, true);
  if (cleared.ok) {
    assert.equal(cleared.input.milestoneId, null);
    const validated = validateTaskUpdateInput(cleared.input);
    assert.equal(validated.ok, true);
    if (validated.ok) assert.equal(validated.value.milestoneId, null);
  }

  const changed = prepareUpdateTaskPayload(
    baseUpdateForm({
      milestoneId: VALID_UUID_2,
      initialMilestoneId: VALID_UUID_3,
    }),
  );
  assert.equal(changed.ok, true);
  if (changed.ok) {
    assert.equal(changed.input.milestoneId, VALID_UUID_2);
    const validated = validateTaskUpdateInput(changed.input);
    assert.equal(validated.ok, true);
    if (validated.ok) assert.equal(validated.value.milestoneId, VALID_UUID_2);
  }

  const noneToNone = prepareUpdateTaskPayload(
    baseUpdateForm({ milestoneId: "", initialMilestoneId: "" }),
  );
  assert.equal(noneToNone.ok, true);
  if (noneToNone.ok) assert.equal("milestoneId" in noneToNone.input, false);
});
