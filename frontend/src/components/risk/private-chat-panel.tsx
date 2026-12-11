"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { deleteThread, loadThread, sendChat } from "@/lib/risk/client";
import { canDeletePrivateThread } from "@/lib/risk/dashboard-view";
import { chatFailure } from "@/lib/risk/validation";
import type { Snapshot, ThreadView } from "@/lib/risk/contract";

export function PrivateChatPanel({ taskId, snapshot, contextReady, onRefresh }: { taskId: string; snapshot: Snapshot | null; contextReady: boolean; onRefresh: () => void }) {
 const [data, setData] = useState<ThreadView | null>(null), [error, setError] = useState<string | null>(null), [draft, setDraft] = useState("");
 const [busy, setBusy] = useState(false), [blocked, setBlocked] = useState(false), [denied, setDenied] = useState(false), [confirmDelete, setConfirmDelete] = useState(false), [retryQuestion, setRetryQuestion] = useState<string | null>(null), [uncertain, setUncertain] = useState(false);
 const seq = useRef(0), lock = useRef(false), pending = useRef<{ content: string; clientMessageId: string } | null>(null);
 const reload = useCallback(async () => { const n = ++seq.current; try { const next = await loadThread(taskId); if (n !== seq.current) return; setData(next); setDenied(false); setBlocked(false); setError(null); } catch (e) { if (n !== seq.current) return; const f = chatFailure(e); setData(null); setError(f.text); setDenied(f.denied); setBlocked(f.stale || f.busy); if (f.denied || f.stale) { setDraft(""); setRetryQuestion(null); pending.current = null; setUncertain(false); setConfirmDelete(false); } } }, [taskId]);
 useEffect(() => {
  const n = ++seq.current;
  loadThread(taskId).then(next => { if (n !== seq.current) return; setData(next); setError(null); }).catch(e => { if (n !== seq.current) return; const f = chatFailure(e); setData(null); setError(f.text); setDenied(f.denied); setBlocked(f.stale || f.busy); });
  return () => { seq.current += 1; };
 }, [taskId]);
 function loseAccess(text: string, isDenied: boolean) { seq.current += 1; setData(null); setDraft(""); setRetryQuestion(null); pending.current = null; setUncertain(false); setConfirmDelete(false); setDenied(isDenied); setBlocked(true); setError(text); }
 async function send(content: string, replay = false) {
  if (lock.current || !contextReady || !data || data.thread.processing || blocked || denied) return;
  if (!content.trim() || Array.from(content).length > 2000) { setError("Câu hỏi cần từ 1 đến 2.000 ký tự."); return; }
  const turn = replay ? pending.current : { content, clientMessageId: crypto.randomUUID() }; if (!turn) return;
  lock.current = true; setBusy(true); setError(null); setRetryQuestion(null); pending.current = turn;
  const n = ++seq.current;
  try { await sendChat(taskId, turn); if (n !== seq.current) return; pending.current = null; setUncertain(false); setDraft(""); await reload(); }
  catch (e) { if (n !== seq.current) return; const f = chatFailure(e); setError(f.text);
   if (f.denied || f.stale) loseAccess(f.text, f.denied);
   else if (f.busy) { setData(null); setBlocked(true); setUncertain(true); }
   else if (f.savedFailure) { pending.current = null; setUncertain(false); await reload(); setError(f.text); if (f.retryable) setRetryQuestion(turn.content); }
   else if (f.rejected) { pending.current = null; setUncertain(false); if (f.contextUnavailable) { setData(null); setBlocked(true); } }
   else { setUncertain(true); }
  } finally { lock.current = false; setBusy(false); }
 }
 async function remove() { if (lock.current || !data || data.thread.processing) return; lock.current = true; setBusy(true); const n = ++seq.current; try { await deleteThread(taskId); if (n !== seq.current) return; pending.current = null; setUncertain(false); setRetryQuestion(null); setDraft(""); setData(null); setConfirmDelete(false); await reload(); } catch(e) { const f = chatFailure(e); if (f.denied || f.stale) loseAccess(f.text, f.denied); else setError(f.text); } finally { lock.current = false; setBusy(false); } }
 const ready = contextReady && data !== null && !denied && !blocked && !busy && !data.thread.processing;
 const canDelete = canDeletePrivateThread({ hasThreadId: Boolean(data?.thread.id), denied, busy, processing: Boolean(data?.thread.processing) });
 const visible = !denied && !blocked ? data : null;
 const refs = new Set(snapshot?.evidence.map(e => e.id) ?? []);
 return <section className="panel risk-chat" aria-labelledby="chat-title">
  <div className="risk-heading"><div><p className="eyebrow">HỘI THOẠI RIÊNG TƯ</p><h2 id="chat-title">Trợ lý phân tích rủi ro</h2></div><button className="button button-secondary" disabled={busy} onClick={() => void reload()}>Tải lại hội thoại</button></div>
  <p className="risk-hint">Chỉ bạn xem được hội thoại này. Hệ thống giữ tối đa 50 tin nhắn, dùng tối đa 10 tin gần nhất làm ngữ cảnh; hội thoại hết hạn sau 90 ngày không có tin mới.</p>
  {!contextReady && <p className="risk-notice" role="status">Cần bản đánh giá rủi ro hiện hành trước khi tiếp tục trò chuyện.</p>}
  {error && <div className="risk-error" role="alert">{error}{blocked && !denied && <button className="button button-secondary" disabled={busy} onClick={onRefresh}>Tải lại ngữ cảnh</button>}</div>}
  {!data && !error && <p role="status">Đang tải hội thoại…</p>}
  {visible && <><p className="risk-hint">{visible.thread.messageCount}/50 tin nhắn được lưu{visible.thread.expiresAt ? ` · Hết hạn: ${new Date(visible.thread.expiresAt).toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}` : ""}</p>
   <div className="chat-history" aria-label="Lịch sử hội thoại">
    {visible.messages.length === 0 && <p className="risk-hint">Chưa có tin nhắn. Bạn có thể hỏi về các bằng chứng trong bản đánh giá.</p>}
    {visible.messages.map(m => <article className={`chat-message chat-${m.role.toLowerCase()}`} key={m.id}>
     <div className="risk-heading"><strong>{m.role === "USER" ? "Bạn" : "Trợ lý"}</strong><time dateTime={m.createdAt}>{new Date(m.createdAt).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}</time></div>
     {m.status === "FAILED" && <span className="risk-pill risk-warning">Chưa trả lời thành công</span>}
     <p>{m.content || "Nội dung không còn được phép hiển thị trong ngữ cảnh hiện tại."}</p>
     {m.evidenceRefs.filter(e => e.snapshotId === snapshot?.id && refs.has(e.evidenceId)).map(e => <a className="risk-reference" key={e.evidenceId} href={`#risk-evidence-${encodeURIComponent(e.evidenceId)}`}>Xem bằng chứng liên quan</a>)}
     {m.suggestions.map((s, i) => <div className="risk-suggestion" key={i}><strong>{s.title}</strong><p>{s.description}</p></div>)}
    </article>)}
   </div></>}
  {data?.thread.processing && <p role="status">Trợ lý đang xử lý một lượt. Tải lại hội thoại để kiểm tra kết quả.</p>}
  {uncertain && !denied && <div className="risk-notice"><p>Chưa xác nhận được kết quả lượt gửi trước. Gửi lại cùng lượt giúp tránh tạo tin nhắn trùng.</p><button className="button button-secondary" disabled={!ready} onClick={() => void send(pending.current?.content ?? "", true)}>Gửi lại lượt trước</button></div>}
  {retryQuestion && <button className="button button-secondary" disabled={!ready} onClick={() => void send(retryQuestion)}>Thử lại câu hỏi</button>}
  <form className="risk-form" onSubmit={e => { e.preventDefault(); if (!uncertain) void send(draft); }}>
   <label className="field">Câu hỏi của bạn<textarea aria-label="Câu hỏi của bạn" value={draft} disabled={!ready || uncertain} rows={3} onChange={e => setDraft(e.target.value)} aria-describedby="chat-limit" /></label>
   <div className="risk-heading"><span id="chat-limit" className="risk-hint">{Array.from(draft).length}/2.000 ký tự</span><button className="button button-primary" disabled={!ready || uncertain || !draft.trim() || Array.from(draft).length > 2000}>{busy ? "Đang xử lý…" : "Gửi câu hỏi"}</button></div>
  </form>
  {visible?.thread.id && <div className="chat-delete">{confirmDelete ? <><p>Xóa toàn bộ hội thoại riêng của bạn trong công việc này?</p><button className="button button-secondary" disabled={!canDelete} onClick={() => void remove()}>Xác nhận xóa hội thoại</button><button className="button button-secondary" disabled={busy} onClick={() => setConfirmDelete(false)}>Giữ hội thoại</button></> : <button className="button button-secondary" disabled={!canDelete} onClick={() => setConfirmDelete(true)}>Xóa hội thoại của tôi</button>}</div>}
 </section>;
}
