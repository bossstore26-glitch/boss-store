import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ShoppingBag, CreditCard, ShieldCheck, ArrowRight, CheckCircle2, Loader2, ChevronDown } from 'lucide-react';
import QRCode from 'qrcode';
// ตารางเรทเดียวกับ server (server เป็นตัวตัดสินจริง หน้าเว็บใช้แสดงผล)
import { GAMES, GAME_KEYS, MAX_BAHT, chipsFor, rateNote, formatChips, minBaht, gameOf } from '../api/_rates.js';
import { t, LangSwitch, currentLang } from './i18n.jsx';

const POLL_MS = 3000;

// 26 พ.ย.: ngrok ใช้หมดโควตา (เรียกเข้าคอมร้าน ~13,000 ครั้ง/วัน ครึ่งหนึ่งคือหน้ารอจ่ายถามสถานะทุก 4–5 วิ)
// → ถามถี่แค่ช่วงแรก แล้วค่อยห่างขึ้น · แท็บที่ลูกค้าไม่ได้ดูอยู่ถามห่าง · กลับมาดูแท็บแล้วถามทันที
function statusPollDelay(startedAt) {
  const age = Date.now() - startedAt;
  const base = age < 3 * 60000 ? 3000 : age < 30 * 60000 ? 10000 : 60000;
  return typeof document !== 'undefined' && document.hidden ? Math.max(base, 60000) : base;
}

function useStatusPoll(tick, deps) {
  useEffect(() => {
    let stopped = false;
    let timer;
    const started = Date.now();
    const run = async () => {
      clearTimeout(timer);
      const done = await tick(() => stopped);
      if (!stopped && !done) timer = setTimeout(run, statusPollDelay(started));
    };
    const onVisible = () => { if (!document.hidden && !stopped) run(); };
    document.addEventListener('visibilitychange', onVisible);
    timer = setTimeout(run, 1500);
    return () => { stopped = true; clearTimeout(timer); document.removeEventListener('visibilitychange', onVisible); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}
const STORAGE_KEY = 'bossstore_pending_qr';

// ข้อความกลาง QR (QR ใช้ระดับแก้ผิด H ทนการบังได้ราว 30%)
// ใส่เกม + ไอดีที่ลูกค้ากรอก กันโกงสามเส้า: คนที่ได้รูป QR ต่อมาจะเห็นว่ากำลังจ่ายเติมเกมให้ไอดีไหน
// (ครอบตัดป้ายออก QR จะสแกนไม่ได้) ขนาดกล่อง/ตัวอักษรเท่าป้ายเดิมที่ทดสอบสแกนแล้ว
// เกมที่บอทค้นตัวละครให้ดูก่อนจ่ายได้ (12 พ.ย. เพิ่ม Siam หลังร้านล็อกอินบัญชี VIP ในจอรับเหรียญ)
const CHECK_ID_GAMES = ['royal', 'siam'];

// 18 พ.ย. ร้านสั่ง: กด "คัดลอก" แล้วเลื่อนลงไปข้อ 2 ให้เอง
function scrollStep(ref) {
  try {
    setTimeout(() => ref && ref.current && ref.current.scrollIntoView({ behavior: 'smooth', block: 'center' }), 180);
  } catch { /* เพิกเฉย */ }
}

function qrLabel(game, gameId) {
  return [`เติม ${gameOf(game).name}`, `ID ${gameId}`, 'ร้าน BOSS STORE'];
}

// ข้อความแนะนำให้ลูกค้าวางใน {t('memoName')} ตอนโอน (ร้านสั่ง 14 พ.ย. · ไม่บังคับ บอทไม่ได้ตรวจ)
// เหยื่อโกงสามเส้าที่ต้องพิมพ์ "เติม Royal ..." จะสะดุดใจ + เป็นหลักฐานบนสลิป
function slipNote(game, gameId) {
  return `เติม ${gameOf(game).name.replace(/\s*Game$/i, '')} ไอดี ${gameId} เพจ BOSS STORE`;
}

async function copyToClipboard(text) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); } catch { /* ignore */ }
    ta.remove();
  }
}

// ธนาคารให้ลูกค้าเลือก (รหัสเดียวกับที่ Slip2Go ส่งมาในสลิป · len = จำนวนหลักเลขบัญชี · อื่นๆ = 10–15)
// โลโก้ธนาคาร: github.com/omise/banks-logo (MIT) → public/banks/*.svg · สีพื้นวงกลมตาม banks.json ของ repo
export const BANKS = [
  { code: '004', name: 'กสิกร', len: 10, logo: 'kbank', color: '#138f2d' },
  { code: '014', name: 'ไทยพาณิชย์', len: 10, logo: 'scb', color: '#4e2e7f' },
  { code: '006', name: 'กรุงไทย', len: 10, logo: 'ktb', color: '#1ba5e1' },
  { code: '002', name: 'กรุงเทพ', len: 10, logo: 'bbl', color: '#1e4598' },
  { code: '025', name: 'กรุงศรี', len: 10, logo: 'bay', color: '#fec43b' },
  { code: '011', name: 'ttb', len: 10, logo: 'ttb', color: '#ffffff' },  // 24 พ.ย. ร้านสั่ง: ใช้โลโก้ ttb สี (ฟ้า/ส้ม/น้ำเงิน) บนพื้นขาว
  { code: '030', name: 'ออมสิน', len: 12, logo: 'gsb', color: '#eb198d' },
  { code: '034', name: 'ธ.ก.ส.', len: 12, logo: 'baac', color: '#4b9b1d' },
  { code: '069', name: 'เกียรตินาคินภัทร', len: 14, lens: [10, 14], logo: 'kkp', color: '#7b67ee' },  // 4 ธ.ค. ร้านสั่ง: เพิ่มไว้ล่างสุด · รับ 10 หรือ 14 หลัก
  { code: 'other', name: 'อื่นๆ', len: 0 },
];

function BankLogo({ bank, size = 26 }) {
  const box = { width: size, height: size, borderRadius: '50%', flex: 'none', display: 'inline-flex',
    alignItems: 'center', justifyContent: 'center', overflow: 'hidden' };
  if (!bank || !bank.logo) {
    return <span aria-hidden="true" style={{ ...box, background: 'var(--line)', fontSize: size * 0.55 }}>🏦</span>;
  }
  return (
    <span aria-hidden="true" style={{ ...box, background: bank.color }}>
      <img src={`/banks/${bank.logo}.svg`} alt="" width={size * 0.72} height={size * 0.72} style={{ display: 'block' }} />
    </span>
  );
}

// 24 พ.ย. ร้านสั่ง: ช่องเลือกธนาคารมีโลโก้ (select ปกติใส่รูปไม่ได้ → ทำ dropdown เอง)
export function BankPicker({ value, onPick, invalid, placeholder, otherLabel, onBlur }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => { if (ref.current && !ref.current.contains(e.target)) { setOpen(false); onBlur && onBlur(); } };
    const esc = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', esc); };
  }, [open, onBlur]);
  const sel = BANKS.find((b) => b.code === value);
  const label = (b) => `${b.code === 'other' ? otherLabel : b.name}${b.len ? ` (${b.lens ? b.lens.join(' หรือ ') : b.len} หลัก)` : ''}`;
  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <button
        id="bankCode"
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-invalid={invalid}
        onClick={() => setOpen((o) => !o)}
        style={{
          width: '100%', display: 'flex', alignItems: 'center', gap: 10, textAlign: 'left',
          padding: sel ? '9px 38px 9px 12px' : '13px 38px 13px 14px', borderRadius: 14, cursor: 'pointer',
          border: `2px solid ${invalid ? 'var(--red)' : open ? 'var(--ink)' : 'var(--line)'}`,
          background: invalid ? 'var(--bad-bg)' : 'var(--card2)',
          color: sel ? 'var(--ink)' : 'var(--muted)', fontSize: 15, fontWeight: 700, outline: 'none',
          backgroundImage: 'linear-gradient(45deg, transparent 50%, currentColor 50%), linear-gradient(135deg, currentColor 50%, transparent 50%)',
          backgroundPosition: 'calc(100% - 19px) calc(50% + 1px), calc(100% - 13px) calc(50% + 1px)',
          backgroundSize: '6px 6px, 6px 6px', backgroundRepeat: 'no-repeat',
        }}
      >
        {sel && <BankLogo bank={sel} />}
        <span>{sel ? label(sel) : placeholder}</span>
      </button>
      {open && (
        <ul
          role="listbox"
          aria-labelledby="bankCode"
          style={{
            position: 'absolute', zIndex: 20, left: 0, right: 0, top: 'calc(100% + 6px)', margin: 0, padding: 6,
            listStyle: 'none', background: 'var(--card)', border: '1.5px solid var(--line)', borderRadius: 14,
            boxShadow: '0 12px 30px rgba(0,0,0,.35)', maxHeight: 340, overflowY: 'auto',
          }}
        >
          {BANKS.map((b) => (
            <li key={b.code} role="option" aria-selected={b.code === value}>
              <button
                type="button"
                onClick={() => { onPick(b.code); setOpen(false); }}
                style={{
                  width: '100%', display: 'flex', alignItems: 'center', gap: 10, padding: '8px 10px', border: 0,
                  borderRadius: 10, cursor: 'pointer', textAlign: 'left', fontSize: 15, fontWeight: 700,
                  color: 'var(--ink)', background: b.code === value ? 'var(--card2)' : 'transparent',
                }}
              >
                <BankLogo bank={b} />
                <span>{label(b)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const MEMO_STEP = (<>ก่อนกดโอนเงิน จะมีช่อง <b>"บันทึก/บันทึกช่วยจำ"</b><br />ให้คัดลอกข้อความข้อ 1 วางก่อนโอนเงิน</>);

function SlipNote({ game, gameId, text, onCopied }) {
  const note = text || slipNote(game, gameId);
  const [copied, setCopied] = useState(false);
  return (
    <div className="bs-note">
      <span>{note}</span>
      <button type="button" className="bs-note-btn" onClick={async () => {
        await copyToClipboard(note);
        setCopied(true);
        if (onCopied) onCopied();
        setTimeout(() => setCopied(false), 2000);
      }}>{copied ? 'คัดลอกแล้ว ✓' : 'คัดลอก'}</button>
    </div>
  );
}

function loadPending() {
  try {
    const p = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    if (p && p.expiresAt && p.expiresAt * 1000 > Date.now()) return p;
  } catch {}
  return null;
}
// ร้านขอ 12 พ.ย.: จำไอดีเกมที่ลูกค้าเคยเติม (แยกตามเกม ล่าสุด 3 ไอดี) ไว้ในเครื่องลูกค้า · มีปุ่ม × ลบออกได้
const RECENT_KEY = 'bossstore_recent_ids';
const RECENT_MAX = 3;
function loadRecent() {
  try {
    const r = JSON.parse(localStorage.getItem(RECENT_KEY) || '{}');
    return r && typeof r === 'object' ? r : {};
  } catch { return {}; }
}
function saveRecent(r) {
  try { localStorage.setItem(RECENT_KEY, JSON.stringify(r)); } catch { /* ข้ามได้ */ }
}
function savePending(p) {
  try {
    if (p) localStorage.setItem(STORAGE_KEY, JSON.stringify(p));
    else localStorage.removeItem(STORAGE_KEY);
  } catch {}
}

// แถบเตือนบน/ล่างของรูป QR กันโกงสามเส้า (โจรส่ง QR ให้เหยื่อโอนค่าสินค้าอื่น) · ร้านสั่ง 14 พ.ย.
const QR_WARN_TOP = ['ใช้บัญชีตัวเองเติมเหรียญเท่านั้น'];
const QR_WARN_BOTTOM = ['หากใช้บัญชีผู้อื่น เหรียญจะไม่ถูกส่ง'];

async function drawQr(canvas, data, label) {
  const size = 600;
  const lineH = 46;
  const topH = 24 + QR_WARN_TOP.length * lineH;
  const bottomH = 24 + QR_WARN_BOTTOM.length * lineH;
  const qr = document.createElement('canvas');
  await QRCode.toCanvas(qr, data, {
    errorCorrectionLevel: 'H',
    margin: 2,
    width: size,
    color: { dark: '#000000', light: '#ffffff' },
  });
  canvas.width = size;
  canvas.height = topH + size + bottomH;
  canvas.style.width = '';
  canvas.style.height = '';
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#dc2626';
  ctx.fillRect(0, 0, size, canvas.height);
  ctx.drawImage(qr, 0, topH);
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 36px "Noto Sans Thai", "Leelawadee UI", Tahoma, sans-serif';
  QR_WARN_TOP.forEach((t, i) => ctx.fillText(t, size / 2, 12 + lineH * (i + 0.5), size - 24));
  QR_WARN_BOTTOM.forEach((t, i) => ctx.fillText(t, size / 2, topH + size + 12 + lineH * (i + 0.5), size - 24));
  ctx.translate(0, topH); // ป้ายเกม/ไอดีกลาง QR วาดตามพิกัดเดิม
  // กล่องขาวตรงกลาง แล้ววางข้อความสีแดง
  // ขนาดนี้ทดสอบแล้วสแกนติดแม้ภาพเล็ก ถ้าขยายกล่อง/ตัวอักษร แอปธนาคารอาจสแกนไม่ติด
  const boxW = size * 0.5;
  const boxH = size * 0.17;
  const x = (size - boxW) / 2;
  const y = (size - boxH) / 2;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(x, y, boxW, boxH);
  ctx.fillStyle = '#dc2626';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 23px "Noto Sans Thai", "Leelawadee UI", Tahoma, sans-serif';
  const labelH = boxH / (label.length + 0.4);
  label.forEach((line, i) => {
    ctx.fillText(line, size / 2, y + labelH * (i + 0.7), boxW - 12);
  });
}

// บันทึก QR: คอม = ดาวน์โหลดไฟล์, มือถือ = เมนูแชร์ของเครื่อง (มี "บันทึกรูปภาพ")
// เบราว์เซอร์ในแอป (Messenger/Facebook/LINE) ไม่รองรับทั้งสองแบบ → โชว์รูปใหญ่ให้กดค้างบันทึก
async function saveQrImage(canvas, filename, showPreview) {
  const dataUrl = canvas.toDataURL('image/png');
  const mobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  if (!mobile) {
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = filename;
    a.click();
    return;
  }
  try {
    const blob = await (await fetch(dataUrl)).blob();
    const file = new File([blob], filename, { type: 'image/png' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file] });
      return;
    }
  } catch (e) {
    if (e && e.name === 'AbortError') return; // ลูกค้ากดปิดเมนูแชร์เอง
  }
  showPreview(dataUrl);
}

function QrPreview({ src, onClose }) {
  if (!src) return null;
  return (
    <div
      className="fixed inset-0 z-50 bg-black/85 flex flex-col items-center justify-center px-4"
      role="dialog"
      aria-modal="true"
      aria-label="บันทึกรูป QR"
      onClick={onClose}
    >
      <img src={src} alt="QR พร้อมเพย์ BOSS STORE" className="w-72 h-auto max-h-[75vh] object-contain bg-white rounded-2xl p-2" onClick={(e) => e.stopPropagation()} />
      <p className="mt-4 text-white text-center font-bold">กดค้างที่รูป แล้วเลือก "บันทึกรูปภาพ"</p>
      <p className="mt-1 text-gray-300 text-xs text-center leading-relaxed">
        ถ้ากดค้างแล้วไม่มีเมนู ให้แคปหน้าจอแทน
        <br />หรือกด ⋯ มุมขวาบน แล้วเลือกเปิดใน Safari / Chrome
      </p>
      <button type="button" onClick={onClose} className="mt-5 text-white underline underline-offset-4">
        ปิด
      </button>
    </div>
  );
}

// รหัสรายการ 6 ตัว (ร้านใช้จับคู่กับข้อความ "รอตรวจ" ใน Telegram เวลาลูกค้าทักแชทเพจ)
// รายการเก่าแบบ Stripe (pi_...) ไม่มีรหัสนี้ → ไม่แสดง
// ร้านขอ 9 พ.ย.: ให้เห็นรหัสหลังจ่าย/อัปสลิปแล้วเท่านั้น (ทักเพจมาพร้อมรหัส = จ่ายแล้ว)
// fallbackAt = เวลา(ms)ที่จะโผล่ปุ่ม "โอนแล้วแต่ยังไม่ขึ้น?" กันกรณีระบบแจ้งเงินเข้าช้า/หลุด
function OrderCode({ id, visible, fallbackAt = 0, gameName = '', gameId = '', review = false }) {
  const [revealed, setRevealed] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (visible || revealed || !fallbackAt) return undefined;
    const t = setInterval(() => setNow(Date.now()), 2000);
    return () => clearInterval(t);
  }, [visible, revealed, fallbackAt]);
  if (!/^[A-Z0-9]{6}$/.test(String(id || ''))) return null;
  if (!visible && !revealed) {
    if (!fallbackAt || now < fallbackAt) return null;
    return (
      <button type="button" onClick={() => setRevealed(true)} className="bs-link muted" style={{ marginTop: 10, fontSize: 12 }}>
        โอนแล้วแต่ยังไม่ขึ้น? ดูรหัสรายการ
      </button>
    );
  }
  // ข้อความที่คัดลอก = บรรทัดบน ("เติม ... ให้ไอดี ...") + รหัสออเดอร์
  // ร้านสั่ง 18 พ.ย.: ตอนรอตรวจ (เติมครั้งแรก) คัดลอกเป็นประโยคพร้อมส่งในแชท LINE/Messenger
  const copyText = review
    ? `ยืนยันตัวตนเติมครั้งแรก ออเดอร์ #${id} ไอดี ${gameId}`
    : `เติม ${gameName} ให้ไอดี ${gameId} #${id}`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(copyText);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = copyText;
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); } catch { /* ignore */ }
      ta.remove();
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <>
      <div className="bs-coderow">
        <span>รหัสออเดอร์ <b className="select-all">#{id}</b></span>
        <button type="button" onClick={copy} className="bs-copy">{copied ? 'คัดลอกแล้ว ✓' : 'คัดลอก'}</button>
      </div>
      <p className="bs-codenote">แจ้งรหัสนี้ที่เพจ BOSS STORE เมื่อเติมช้ากว่า 3 นาที</p>
    </>
  );
}

// กล่องบนสุดของหน้าจ่าย (ร้านขอ 12 พ.ย. ให้คงแบบเดิม): "เติม <เกม> ให้ไอดี <ไอดี>" + รหัสออเดอร์ + ปุ่มคัดลอก
// ร้านสั่ง 12 พ.ย. (รอบ 2): ซ่อนรหัสออเดอร์จนกว่าลูกค้าจะโอน/อัปสลิป (ยังไม่จ่ายไม่ต้องเห็นรหัส)
// ถ้าเลย fallbackAt แล้วยังไม่ขึ้น มีลิงก์ "โอนแล้วแต่ยังไม่ขึ้น? ดูรหัสรายการ" ให้กดเปิดเอง
function OrderBox({ pending, visible = true, fallbackAt = 0, review = false }) {
  return (
    <div className="bs-orderbox">
      <p className="t">เติม <b>{gameOf(pending.game).name}</b> ให้ไอดี <b className="id">{pending.gameId}</b></p>
      <OrderCode id={pending.id} gameName={gameOf(pending.game).name} gameId={pending.gameId}
        visible={visible} fallbackAt={fallbackAt} review={review} />
    </div>
  );
}

// 15 ธ.ค. ร้านสั่ง: ปิดร้านชั่วคราว (ปิดปรับปรุง) พร้อมเวลานับถอยหลังบนหน้าเว็บ หมดเวลาเปิดเองอัตโนมัติ
function MaintenanceCountdownCard({ maint, leftSec }) {
  const hh = String(Math.floor(leftSec / 3600)).padStart(2, '0');
  const mm = String(Math.floor((leftSec % 3600) / 60)).padStart(2, '0');
  const ss = String(leftSec % 60).padStart(2, '0');
  let openTimeText = '';
  try {
    const dt = new Date(maint.untilIso || maint.until * 1000);
    if (!Number.isNaN(dt.getTime())) {
      const th = new Intl.DateTimeFormat('th-TH', {
        timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit', hour12: false,
      }).format(dt);
      openTimeText = `คาดว่าจะเปิดให้บริการเวลา ${th} น.`;
    }
  } catch { /* ข้ามได้ */ }
  return (
    <div role="alert" style={{
      padding: '16px 16px', borderRadius: 16,
      border: '2px solid #f59e0b',
      background: 'linear-gradient(135deg, rgba(245,158,11,.20), rgba(234,88,12,.14))',
      color: 'var(--ink)', textAlign: 'center', lineHeight: 1.5,
    }}>
      <div style={{ font: '800 16px/1.35 Prompt,sans-serif', color: '#f59e0b' }}>
        🛠️ ปิดปรับปรุงระบบชั่วคราว
      </div>
      <div style={{ marginTop: 4, fontSize: 13.5 }}>
        {maint.text || 'ร้านกำลังปิดปรับปรุงระบบชั่วคราว'}
      </div>
      <div style={{
        marginTop: 10, padding: '10px 12px', borderRadius: 12,
        background: 'rgba(0,0,0,.22)', border: '1px solid rgba(245,158,11,.45)',
      }}>
        <div style={{ fontSize: 12, opacity: 0.9 }}>เปิดให้บริการอีกครั้งใน</div>
        <div style={{ font: '800 28px/1.25 Prompt,sans-serif', fontVariantNumeric: 'tabular-nums', color: '#fbbf24', marginTop: 2 }}>
          {hh}:{mm}:{ss}
        </div>
        {openTimeText && <div style={{ fontSize: 12, opacity: 0.88, marginTop: 2 }}>{openTimeText}</div>}
      </div>
      <div style={{ marginTop: 8, fontSize: 12, opacity: 0.85 }}>
        ยังไม่มีการเรียกเก็บเงิน · หน้าเว็บจะเปิดรับออเดอร์ให้อัตโนมัติเมื่อครบเวลา
      </div>
    </div>
  );
}

// 13 ธ.ค. ร้านสั่ง: ป้ายเตือนลูกค้าใหม่ฝั่งเติมเหรียญช่วงดึก (03:00–09:00 น.) ดีไซน์เดียวกับฝั่งฝากขาย
function NewCustomerNightBanner({ start = '03:00', end = '09:00', style = {} }) {
  return (
    <div role="alert" style={{
      padding: '12px 14px', borderRadius: 14,
      border: '2px solid #f59e0b',
      background: 'linear-gradient(135deg, rgba(245,158,11,.20), rgba(234,88,12,.14))',
      color: 'var(--ink)', lineHeight: 1.5, ...style,
    }}>
      <div style={{ font: '800 14.5px/1.35 Prompt,sans-serif', color: '#f59e0b' }}>
        🌙 แจ้งเวลาอนุมัติลูกค้าใหม่ ({start} – {end} น.)
      </div>
      <div style={{ marginTop: 4, fontSize: 13.5 }}>
        ออเดอร์ลูกค้าใหม่ที่เติมช่วงนี้จะได้รับอนุมัติตอน <b>{end} น.</b> ครับ
      </div>
      <div style={{ marginTop: 4, fontSize: 12.5, opacity: 0.92 }}>
        ✅ <i>หลังจากอนุมัติครั้งแรกแล้ว ครั้งต่อไปเติมเข้าออโต้ทันที 24 ชม. ไม่ติดอนุมัติอีกครับ</i>
      </div>
    </div>
  );
}

// 4 ธ.ค. ร้านสั่ง: หน้า "รอตรวจสอบ" (เติมครั้งแรก/ยังไม่ผูกบัญชี) รวมกล่องข้อความ+ปุ่มคัดลอกไว้กับปุ่ม LINE/Messenger แบบฝั่งฝากขาย
// 13 ธ.ค. ร้านสั่ง: ถ้าติดรอตรวจช่วงดึก (มี approve_resume_at) → แจ้งรอบเช้า 09:00 น. + นับถอยหลัง + ซ่อนปุ่มทักจนเลย 09:10 น.
function FirstReviewBox({ pending, verify = null, onState = null, nightApprove = null }) {
  const [copied, setCopied] = useState(false);
  const [, setTick] = useState(0);
  const resumeIso = nightApprove?.resumeAt || null;
  const resumeMs = resumeIso ? Date.parse(resumeIso) : NaN;
  const hasNightResume = Number.isFinite(resumeMs);
  useEffect(() => {
    if (!hasNightResume) return undefined;
    const t = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [hasNightResume]);

  // 16 ธ.ค. ร้านสั่ง: ข้อความเดียวกันทั้งฝั่งเติม/ฝากขาย
  const msg = `คัดลอกข้อความนี้ส่งให้แอดมินเพื่อยืนยันตัวตนเติมหรือขายครั้งแรก ออเดอร์ #${pending.id} ไอดี ${pending.gameId}`;
  const chatBlock = (
    <>
      <div style={{ marginTop: 10, fontWeight: 700, fontSize: 13 }}>1. กดคัดลอกข้อความนี้</div>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 6, padding: '10px 12px', borderRadius: 10,
        background: 'rgba(0,0,0,.25)', border: '1px dashed currentColor' }}>
        <b style={{ flex: 1, wordBreak: 'break-word', color: 'var(--ink)', fontSize: 13, lineHeight: 1.4 }}>{msg}</b>
        <button type="button" className="bs-btn primary" style={{ width: 'auto', flex: 'none', padding: '8px 12px', fontSize: 13.5, margin: 0 }}
          onClick={async () => { await copyToClipboard(msg); setCopied(true); setTimeout(() => setCopied(false), 2000); }}>
          {copied ? '✓ คัดลอกแล้ว' : '📋 คัดลอก'}</button>
      </div>
      <div style={{ marginTop: 10, fontWeight: 700, fontSize: 13 }}>2. กดปุ่มด้านล่าง ส่งข้อความให้แอดมิน</div>
      <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
        <a className="bs-btn" style={{ flex: 1, background: '#06C755', color: '#fff' }} href={LINE_OA_URL} target="_blank" rel="noopener noreferrer">LINE</a>
        <a className="bs-btn" style={{ flex: 1, background: '#0084FF', color: '#fff' }} href={MESSENGER_URL} target="_blank" rel="noopener noreferrer">
          Messenger<span className="bs-badge" style={{ marginLeft: 6, background: '#fff', whiteSpace: 'nowrap', flex: 'none', padding: '4px 7px' }}>เร็วสุด</span>
        </a>
      </div>
    </>
  );

  if (hasNightResume) {
    const nowMs = Date.now();
    const leftSec = Math.max(0, Math.ceil((resumeMs - nowMs) / 1000));
    const hh = Math.floor(leftSec / 3600);
    const mm = Math.floor((leftSec % 3600) / 60);
    const ss = leftSec % 60;
    const hhmmss = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
    const nightLate = nowMs >= resumeMs + 10 * 60 * 1000;
    const end = nightApprove?.end || '09:00';
    return (
      <div className="bs-alert warn" style={{
        border: '2px solid #f59e0b',
        background: 'linear-gradient(135deg, rgba(245,158,11,.18), rgba(234,88,12,.12))',
        color: 'var(--ink)',
      }}>
        <b style={{ display: 'block', font: '800 15.5px/1.4 Prompt,sans-serif', color: '#f59e0b' }}>
          🌙 ได้รับยอดเรียบร้อยแล้ว · รอแอดมินอนุมัติรอบเช้า {end} น.
        </b>
        <div style={{
          marginTop: 10, padding: '10px 12px', borderRadius: 12,
          background: 'rgba(0,0,0,.22)', border: '1px solid rgba(245,158,11,.45)',
          textAlign: 'center',
        }}>
          {leftSec > 0 ? (
            <>
              <div style={{ fontSize: 12.5, opacity: 0.9 }}>นับถอยหลังสู่รอบอนุมัติ {end} น.</div>
              <div style={{ font: '800 22px/1.3 Prompt,sans-serif', fontVariantNumeric: 'tabular-nums', color: '#fbbf24', marginTop: 2 }}>
                อีก {hhmmss}
              </div>
            </>
          ) : (
            <div style={{ font: '700 13.5px/1.45 Prompt,sans-serif', color: '#fbbf24' }}>
              ⏱️ ถึงเวลารอบเช้า {end} น. แล้ว · แอดมินกำลังทยอยอนุมัติตามคิวครับ
            </div>
          )}
        </div>
        <div style={{ marginTop: 10, fontSize: 13, lineHeight: 1.5 }}>
          ✅ <i>หลังจากอนุมัติครั้งนี้แล้ว ครั้งต่อไปเติมเข้าออโต้ทันทีครับ</i>
        </div>
        <div className="bs-cap" style={{ marginTop: 6, lineHeight: 1.5 }}>
          ไม่ต้องโอนหรืออัปสลิปซ้ำ · เมื่อแอดมินอนุมัติ บอทจะส่งเหรียญเข้าไอดีให้อัตโนมัติทันที
        </div>
        {nightLate && (
          <div style={{ marginTop: 12, paddingTop: 10, borderTop: '1px dashed rgba(245,158,11,.45)' }}>
            <div style={{ fontWeight: 700, fontSize: 13, color: '#f59e0b' }}>
              ⏰ เลยเวลา {end} น. เกิน 10 นาทีแล้วยังไม่ได้รับเหรียญ? ทักแอดมินได้เลย
            </div>
            {chatBlock}
          </div>
        )}
        {verify && onState && <VerifyBox pending={pending} verify={verify} onState={onState} />}
      </div>
    );
  }

  return (
    <div className="bs-alert warn" style={{ border: '2px solid var(--warn)' }}>
      <b style={{ display: 'block', font: '800 16px/1.35 Prompt,sans-serif' }}>📩 ได้รับเงินแล้ว · ติดต่อแอดมินเพื่อรับเหรียญ</b>
      <div style={{ marginTop: 8, padding: '9px 11px', borderRadius: 10, border: '1px solid var(--bad-line)', background: 'var(--bad-bg)', color: 'var(--bad)', font: '700 13px/1.45 Prompt,sans-serif' }}>
        ⚠️ เติมครั้งแรกต้องยืนยันตัวตน (ทำครั้งเดียว)<br />ต้องทักแชทส่งรหัสให้แอดมินก่อน ร้านถึงจะส่งเหรียญให้ครับ
      </div>
      {chatBlock}
      <div className="bs-cap" style={{ marginTop: 10, lineHeight: 1.5 }}>
        ไม่ต้องโอนหรืออัปสลิปซ้ำ · หลังแอดมินยืนยันจะได้รับเหรียญทันที<br />(ครั้งต่อไปจากบัญชีเดิม เหรียญเข้าอัตโนมัติ)
      </div>
      {verify && onState && <VerifyBox pending={pending} verify={verify} onState={onState} />}
    </div>
  );
}

// ป๊อปอัปเมื่อบอทส่งเหรียญเข้าไอดีเสร็จจริง กด "ตกลง" กลับหน้าแรก
function DeliveredPopup({ pending, onOk, bonus = 0 }) {
  return (
    <div className="bs-modal" role="dialog" aria-modal="true" aria-labelledby="delivered-title">
      <div className="bs-card" style={{ textAlign: 'center' }}>
        <CheckCircle2 className="w-16 h-16 mx-auto" style={{ color: 'var(--good)' }} />
        <h2 id="delivered-title" className="bs-h2" style={{ marginTop: 10 }}>ส่งเหรียญเสร็จแล้ว</h2>
        <p className="bs-gold" style={{ marginTop: 12, font: '800 26px/1.2 Prompt,sans-serif' }}>
          {formatChips(pending.chips, pending.game)} เหรียญ
        </p>
        {bonus > 0 && (
          // ร้านสั่ง 13 พ.ย.: โปรแถม — บอกลูกค้าหลังจ่ายว่าได้แถมเท่าไร (ยอดที่บอทส่งไปจริง)
          <p className="bs-promo-got">🎁 แถมโปรโมชั่น +{formatChips(bonus, pending.game)} เหรียญ</p>
        )}
        <p className="bs-sub" style={{ marginTop: 4 }}>
          เข้า {gameOf(pending.game).name} ไอดี <b className="bs-ink">{pending.gameId}</b> แล้ว
          <br />เข้าเกมตรวจกล่องของขวัญได้เลย ขอบคุณที่ใช้บริการ BOSS STORE
        </p>
        {/* 14 ธ.ค. ร้านสั่ง: เตือนลูกค้าให้เช็กเหรียญและทักแอดมินภายใน 5 นาทีหากเหรียญไม่เข้า */}
        <div className="bs-alert warn" style={{ marginTop: 14, textAlign: 'center', fontSize: 13, lineHeight: 1.5 }}>
          <b>⚠️ หากเหรียญไม่เข้า</b> กรุณาทักหาแอดมินเพื่อตรวจสอบ<b>ภายใน 5 นาที</b>
          {pending.id ? <> (รหัส <b>#{pending.id}</b>)</> : null}
          <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
            <a className="bs-btn" style={{ flex: 1, padding: '8px 10px', fontSize: 13, background: '#06C755', color: '#fff' }} href={LINE_OA_URL} target="_blank" rel="noopener noreferrer">LINE</a>
            <a className="bs-btn" style={{ flex: 1, padding: '8px 10px', fontSize: 13, background: '#0084FF', color: '#fff' }} href={MESSENGER_URL} target="_blank" rel="noopener noreferrer">Messenger</a>
          </div>
        </div>
        <button type="button" autoFocus onClick={onOk} className="bs-btn primary" style={{ marginTop: 14 }}>
          ตกลง
        </button>
      </div>
    </div>
  );
}

function PaymentCard({ pending, onDone, onCancel }) {
  const canvasRef = useRef(null);
  const [status, setStatus] = useState('requires_action');
  const [cancelling, setCancelling] = useState(false);

  useEffect(() => {
    if (canvasRef.current) drawQr(canvasRef.current, pending.qrData, qrLabel(pending.game, pending.gameId)).catch(console.error);
  }, [pending.qrData, pending.game, pending.gameId]);

  // ถามสถานะเป็นระยะ จนจ่ายสำเร็จ / ยกเลิก / หมดเวลา
  useEffect(() => {
    let stopped = false;
    const tick = async () => {
      if (pending.expiresAt * 1000 < Date.now()) {
        setStatus('expired');
        return;
      }
      try {
        const r = await fetch(`/api/payment-status?id=${encodeURIComponent(pending.id)}`);
        const d = await r.json();
        if (stopped) return;
        if (d.status === 'succeeded' || d.status === 'canceled') {
          setStatus(d.status);
          savePending(null);
          return;
        }
      } catch {}
      if (!stopped) timer = setTimeout(tick, POLL_MS);
    };
    let timer = setTimeout(tick, POLL_MS);
    return () => { stopped = true; clearTimeout(timer); };
  }, [pending.id, pending.expiresAt]);

  const saveQr = () => {
    const a = document.createElement('a');
    a.href = canvasRef.current.toDataURL('image/png');
    a.download = `BOSS-STORE-QR-${pending.amount}บาท.png`;
    a.click();
  };

  const cancel = async () => {
    setCancelling(true);
    try {
      const r = await fetch('/api/cancel-payment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: pending.id }),
      });
      const d = await r.json();
      if (d.status === 'succeeded') {
        setStatus('succeeded');
        savePending(null);
        setCancelling(false);
        return;
      }
    } catch {}
    savePending(null);
    onCancel();
  };

  const paid = status === 'succeeded';
  const dead = status === 'canceled' || status === 'expired';

  return (
    <>
      <div className="bs-row" style={{ marginBottom: 12 }}>
        <h1 className="bs-h1" style={{ fontSize: 28 }}>สแกนจ่าย</h1>
      </div>
      <OrderBox pending={pending} visible={paid} />
      <div className="bs-qrbox">
        <div className="bs-muted" style={{ fontSize: 12.5 }}>ยอดชำระ</div>
        <div className="big">{pending.amount.toLocaleString(undefined, { minimumFractionDigits: 2 })}<small>บาท</small></div>
        <div className="bs-gold" style={{ font: '700 14px/1.4 Prompt,sans-serif' }}>{formatChips(pending.chips, pending.game)} เหรียญ</div>
        <div className="bs-qr" style={{ opacity: dead ? 0.3 : 1 }}>
          <canvas ref={canvasRef} className="w-60 h-auto sm:w-64 block" />
        </div>
      </div>
      <div style={{ marginTop: 14 }}>
        {paid ? (
          <div className="bs-alert good">ชำระเงินสำเร็จ ระบบกำลังส่งเหรียญเข้าไอดีของคุณ (ปกติไม่เกิน 2–3 นาที)</div>
        ) : dead ? (
          <div className="bs-alert info">{status === 'expired' ? 'QR หมดอายุแล้ว' : 'ยกเลิกรายการแล้ว'} ยังไม่มีการเรียกเก็บเงิน</div>
        ) : (
          <p className="bs-sub" style={{ display: 'flex', alignItems: 'center', gap: 8, justifyContent: 'center' }}>
            <Loader2 className="w-5 h-5 bs-spin" /> รอการชำระเงิน... สแกนด้วยแอปธนาคาร
          </p>
        )}
      </div>
      <div className="bs-row" style={{ marginTop: 14, justifyContent: 'center', gap: 20 }}>
        {paid || dead ? (
          <button onClick={onDone} className="bs-link">{!paid ? t('newQr') : null}</button>
        ) : (
          <>
            <button onClick={saveQr} className="bs-link">บันทึก QR</button>
            <button onClick={cancel} disabled={cancelling} className="bs-link">
              {cancelling ? 'กำลังยกเลิก...' : 'ยกเลิก / แก้ไขยอด'}
            </button>
          </>
        )}
      </div>
      <p className="bs-cap" style={{ marginTop: 14 }}>ชำระเงินอย่างปลอดภัยผ่าน Stripe</p>
    </>
  );
}

// ย่อภาพสลิปก่อนส่ง (ยาวสุด 1600px JPEG) ให้อัปโหลดเร็วและไม่เกินขนาดที่ server รับ
// QR บนสลิปยังอ่านได้ชัด (สลิปจากแอปธนาคารปกติสูงไม่เกิน ~2000px)
// 14 ธ.ค. (#3DXFAG): รอ img.decode() ก่อนวาดลง canvas และเช็กว่าภาพไม่กลายเป็นสีขาวล้วน (บั๊กเบราว์เซอร์ในแอป)
// ถ้า canvas ออกมาขาวล้วนและไฟล์ต้นฉบับเป็น JPG/PNG/WebP ≤ 2.5MB → ส่งไฟล์ต้นฉบับตรงๆ แทนทันที
function fileToRawDataUrl(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result || ''));
    r.onerror = reject;
    r.readAsDataURL(file);
  });
}

function isCanvasBlankWhite(ctx, w, h) {
  try {
    const d = ctx.getImageData(0, 0, w, h).data;
    const step = Math.max(4, Math.floor((w * h) / 400) * 4);
    for (let i = 0; i < d.length; i += step) {
      if (d[i] < 250 || d[i + 1] < 250 || d[i + 2] < 250) return false;
    }
    return true;
  } catch {
    return false;
  }
}

export async function slipToDataUrl(file) {
  const canRawFallback = file && file.size > 0 && file.size <= 2_500_000 && /^image\/(jpeg|png|webp)$/i.test(file.type || '');
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = reject;
      i.src = url;
    });
    if (typeof img.decode === 'function') {
      await img.decode().catch(() => {});
    }
    const w0 = img.naturalWidth || img.width;
    const h0 = img.naturalHeight || img.height;
    if (!w0 || !h0) {
      if (canRawFallback) return await fileToRawDataUrl(file);
      throw new Error('empty image');
    }
    const scale = Math.min(1, 1600 / Math.max(w0, h0));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(w0 * scale);
    canvas.height = Math.round(h0 * scale);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    if (canRawFallback && isCanvasBlankWhite(ctx, canvas.width, canvas.height)) {
      return await fileToRawDataUrl(file);
    }
    return canvas.toDataURL('image/jpeg', 0.9);
  } catch (err) {
    if (canRawFallback) return await fileToRawDataUrl(file);
    throw err;
  } finally {
    URL.revokeObjectURL(url);
  }
}

// ปุ่มอัปโหลดสลิป: เด้ง + วงแสงกะพริบ (เริ่มทันทีที่เปิดหน้านี้) ปิดเองถ้าเครื่องตั้ง "ลดการเคลื่อนไหว"
const NUDGE_CSS = `
@keyframes upload-nudge-bounce { 0%, 100% { transform: translateY(0) } 12% { transform: translateY(-6px) } 24% { transform: translateY(0) } 34% { transform: translateY(-3px) } 44% { transform: translateY(0) } }
@keyframes upload-nudge-glow { 0%, 100% { box-shadow: 0 0 0 0 rgba(201, 74, 44, .55) } 50% { box-shadow: 0 0 0 10px rgba(201, 74, 44, 0) } }
.upload-nudge { animation: upload-nudge-bounce 2s ease-in-out infinite, upload-nudge-glow 1.4s ease-out infinite; }
@media (prefers-reduced-motion: reduce) { .upload-nudge { animation: upload-nudge-glow 2s ease-out infinite; } }
`;

// ---------- ดีไซน์ใหม่ 12 พ.ย. (ร้านส่งแบบมา: โทนครีม ตัวหนาใหญ่ การ์ดยอดเงินสีเข้ม ปุ่มส้มอิฐ) ----------
// สีทั้งหมดเป็นตัวแปร สลับมืด/สว่างด้วย class theme-dark ที่ <html> (ปุ่มพระจันทร์มุมขวาบน)
const STYLE_CSS = `
@import url('https://fonts.googleapis.com/css2?family=Prompt:wght@500;600;700;800&family=IBM+Plex+Sans+Thai:wght@400;500;600&display=swap');
:root{--bg:#ece7dd;--card:#fbf9f4;--card2:#f4f0e8;--line:#e3ddd1;--ink:#1c1813;--muted:#776e62;--soft:#a39a8d;
  --accent:#c94a2c;--accent-ink:#fff;--accent-hover:#b43f24;--good:#1f8a5b;--good-bg:#e8f4ec;--warn:#9a5b06;--warn-bg:#fbf1dc;
  --bad:#b4321f;--red:#dc2626;--bad-bg:#fbebe6;--bad-line:#f0c7bb;--gold:#c48a1a;--dark:#1f1b16;--dark-ink:#f6f1e8;--chip:#efe9df;--chip-ink:#1c1813;
  --royal:#f0821f;--siam:#8b5cf6;--tmn:#e8771e;--shadow:0 1px 0 rgba(28,24,19,.04),0 10px 30px rgba(28,24,19,.08)}
html.theme-dark{--bg:#12100d;--card:#1c1915;--card2:#25211c;--line:#332e27;--ink:#f3eee6;--muted:#aaa194;--soft:#7f776b;
  --accent:#e0603e;--accent-hover:#ec7351;--good:#4cc68a;--good-bg:#173226;--warn:#f0b65a;--warn-bg:#33270f;
  --bad:#f08a72;--red:#f87171;--bad-bg:#3a1c15;--bad-line:#5c2d22;--gold:#e7b14a;--dark:#0d0b09;--dark-ink:#f6f1e8;--chip:#2c2722;--chip-ink:#f3eee6;
  --shadow:0 10px 30px rgba(0,0,0,.35)}
html,body{background:var(--bg)!important}
.bs-page{min-height:100vh;background:var(--bg);color:var(--ink);display:flex;flex-direction:column;align-items:center;
  padding:20px 14px 40px;font-family:"IBM Plex Sans Thai","Leelawadee UI",Tahoma,sans-serif}
.bs-wrap{width:100%;max-width:440px}
.bs-card{background:var(--card);border:1px solid var(--line);border-radius:26px;box-shadow:var(--shadow);padding:22px 20px}
.bs-head{display:flex;flex-direction:row;align-items:center;justify-content:space-between;gap:6px;margin-bottom:16px;flex-wrap:nowrap}
  .bs-brandrow{flex:0 0 auto;min-width:0}
  .bs-toolrow{flex:0 0 auto;justify-content:flex-end;flex-wrap:nowrap}
  .bs-brandrow{display:flex;align-items:center;justify-content:space-between;gap:8px;min-width:0}
  .bs-toolrow{display:flex;align-items:center;justify-content:flex-end;gap:8px;flex-wrap:wrap;row-gap:6px}
.bs-logo{display:flex;align-items:center;gap:6px;font:800 16px/1 Prompt,sans-serif;letter-spacing:.2px;color:var(--ink);white-space:nowrap;flex:none}
  .bs-logo i{width:24px;height:24px;font-size:11.5px}
.bs-logo i{width:26px;height:26px;border-radius:50%;border:2px solid var(--ink);display:grid;place-items:center;font-style:normal;font-size:12px}
.bs-line{display:inline-flex;align-items:center;gap:2px;background:#06C755;color:#fff;border-radius:999px;padding:4px 8px 4px 6px;
  font:800 11.5px/1 Prompt,sans-serif;letter-spacing:.3px;text-decoration:none;white-space:nowrap;flex:none}
.bs-line span{font-size:13px;line-height:1}
.bs-line:hover{filter:brightness(1.07)}
.bs-pill{display:inline-flex;align-items:center;gap:6px;font:600 12px/1 Prompt,sans-serif;color:var(--ink);white-space:nowrap;flex:none}
.bs-dot{width:8px;height:8px;border-radius:50%;background:var(--good);box-shadow:0 0 0 3px color-mix(in srgb,var(--good) 25%,transparent)}
.bs-lang-label{display:inline}
  @media (max-width:430px){
    .bs-head{gap:6px}
    .bs-logo{font-size:15px;gap:6px}
    .bs-logo i{width:22px;height:22px;font-size:11px}
    .bs-pill{font-size:10.5px;padding:3px 7px;gap:4px}
    .bs-lang-label{display:none}
    .bs-moon{width:30px;height:30px}
  }
  .bs-moon{width:30px;height:30px;border-radius:50%;border:1px solid var(--line);background:var(--card2);color:var(--ink);
  display:grid;place-items:center;cursor:pointer;font-size:15px}
.bs-moon:focus,.bs-btn:focus,.bs-opt:focus,.bs-chipbtn:focus,.bs-method:focus,.bs-link:focus,.bs-copy:focus{outline:none}
.bs-moon:focus-visible,.bs-btn:focus-visible,.bs-opt:focus-visible,.bs-chipbtn:focus-visible,.bs-method:focus-visible,
.bs-link:focus-visible,.bs-copy:focus-visible{outline:2px solid var(--accent);outline-offset:2px;border-radius:12px}
.bs-h1{font:800 clamp(27px,8vw,34px)/1.12 Prompt,sans-serif;color:var(--ink);letter-spacing:-.3px}
.bs-tabs{display:grid;grid-template-columns:1fr 1fr;gap:4px;padding:4px;border-radius:14px;background:var(--card2);border:1px solid var(--line);margin-bottom:16px}
.bs-tabs a{display:flex;align-items:center;justify-content:center;gap:6px;padding:10px 8px;border-radius:10px;font:700 15px/1.1 Prompt,sans-serif;color:var(--muted);text-decoration:none}
.bs-tabs a.on{background:var(--accent);color:var(--accent-ink)}
.bs-tabs a:not(.on):hover{color:var(--ink)}
.bs-tabs .lock{display:flex;align-items:center;justify-content:center;gap:6px;padding:10px 8px;border-radius:10px;font:700 15px/1.1 Prompt,sans-serif;color:var(--soft);cursor:not-allowed;opacity:.75}
.bs-h2{font:800 24px/1.15 Prompt,sans-serif;color:var(--ink)}
.bs-titlerow{display:flex;align-items:flex-start;justify-content:space-between;gap:10px}
.bs-titlerow .bs-h1{flex:none;white-space:nowrap;font-size:clamp(24px,7.4vw,34px)}
.bs-scam{flex:1 1 auto;min-width:0;max-width:170px;display:flex;gap:5px;align-items:flex-start;background:var(--bad-bg);
  border:1px solid var(--bad-line);color:var(--bad);border-radius:14px;padding:8px 9px;margin-top:2px}
.bs-scam b{font:700 11.5px/1.45 Prompt,sans-serif}
@media (max-width:330px){.bs-titlerow{flex-direction:column}.bs-scam{max-width:none}}
.bs-sub{margin-top:8px;font-size:13.5px;color:var(--muted);line-height:1.55}
.bs-label{display:flex;justify-content:space-between;align-items:baseline;margin:0 0 8px;font:600 14px/1.2 Prompt,sans-serif;color:var(--ink)}
.bs-label small{font:400 12px/1 "IBM Plex Sans Thai",sans-serif;color:var(--muted)}
.bs-opt{position:relative;text-align:left;border-radius:16px;border:1.5px solid var(--line);background:var(--card2);padding:12px 14px;
  color:var(--ink);cursor:pointer;transition:border-color .15s,background .15s}
.bs-opt[aria-checked="true"]{background:var(--card);border-color:var(--ink)}
.bs-opt:disabled{opacity:.5;cursor:not-allowed}
.bs-opt b{font:700 15px/1.2 Prompt,sans-serif;display:flex;align-items:center;gap:7px}
.bs-opt span.s{display:block;margin-top:3px;font-size:12px;color:var(--muted)}
.bs-tag{position:absolute;top:-9px;right:10px;background:var(--ink);color:var(--card);font:600 10.5px/1 Prompt,sans-serif;padding:4px 8px;border-radius:999px}
.bs-gdot{width:8px;height:8px;border-radius:50%;display:inline-block}
.bs-input{width:100%;background:var(--card);border:1.5px solid var(--line);border-radius:13px;padding:10px 14px;color:var(--ink);
  font:700 18px/1.2 Prompt,sans-serif;letter-spacing:.5px;outline:none;transition:border-color .15s}
.bs-input:focus{border-color:var(--ink)}
.bs-promo{display:flex;gap:10px;align-items:center;padding:11px 13px;border-radius:14px;
  background:linear-gradient(135deg,color-mix(in srgb,var(--gold) 22%,transparent),color-mix(in srgb,var(--royal) 18%,transparent));
  border:1.5px solid color-mix(in srgb,var(--gold) 55%,transparent)}
.bs-promo .ic{font-size:26px;line-height:1}
.bs-promo b{display:block;font:700 15px/1.3 Prompt,sans-serif;color:var(--ink)}
.bs-promo span{display:block;font-size:12px;color:var(--muted);margin-top:2px}
.bs-promo-got{margin-top:8px;display:inline-block;padding:6px 12px;border-radius:999px;
  background:color-mix(in srgb,var(--gold) 20%,transparent);color:var(--gold);font:700 15px/1.3 Prompt,sans-serif}
.bs-recent{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin-top:8px}
.bs-recent .lbl{font-size:12px;color:var(--muted);margin-right:2px}
.bs-recent .chip{display:inline-flex;align-items:center;background:var(--chip);color:var(--chip-ink);border-radius:999px;border:1.5px solid transparent}
.bs-recent .chip.on{border-color:var(--accent)}
.bs-recent .chip button{background:none;border:0;color:inherit;cursor:pointer}
.bs-recent .chip .id{font:600 13px/1 Prompt,sans-serif;padding:7px 4px 7px 11px;letter-spacing:.3px}
.bs-recent .chip .x{font:400 16px/1 sans-serif;padding:5px 9px 6px 5px;opacity:.6}
.bs-recent .chip .x:hover{opacity:1}
.bs-input::placeholder{color:var(--soft);font-weight:500;letter-spacing:0}
.bs-check{position:absolute;right:14px;top:50%;transform:translateY(-50%);font:600 12.5px/1 Prompt,sans-serif}
.bs-amount{background:var(--dark);color:var(--dark-ink);border-radius:18px;padding:12px 14px 11px}
html.theme-dark .bs-amount{border:1px solid var(--line)}
.bs-amount .top{display:flex;justify-content:space-between;font-size:12px;color:#b9b0a3}
.bs-amount input{width:100%;background:transparent;border:0;outline:none;color:var(--dark-ink);text-align:center;
  font:800 34px/1.1 Prompt,sans-serif;padding:4px 0 0;-moz-appearance:textfield}
.bs-amount input::-webkit-outer-spin-button,.bs-amount input::-webkit-inner-spin-button{-webkit-appearance:none;margin:0}
.bs-amount input::placeholder{color:#7d7468;font:600 20px/1.85 Prompt,sans-serif}
.bs-amount .unit{text-align:center;font-size:12px;color:#b9b0a3;margin-top:-2px}
.bs-amount .coins{margin-top:7px;padding-top:7px;border-top:1px dashed #4a433a;font:700 14px/1.3 Prompt,sans-serif;color:var(--gold)}
.bs-amount .note{font-size:11.5px;color:#9b9284;margin-top:2px}
.bs-chips{display:grid;grid-template-columns:repeat(5,1fr);gap:6px;margin-top:9px}
.bs-chipbtn{background:var(--chip);color:var(--chip-ink);border:0;border-radius:10px;padding:7px 2px;font:700 13px/1.1 Prompt,sans-serif;cursor:pointer;display:flex;flex-direction:column;align-items:center;justify-content:center}
.bs-chipbtn small{display:block;font:600 10px/1.2 "IBM Plex Sans Thai",sans-serif;opacity:.72;margin-top:2px}
.bs-chipbtn.best{box-shadow:inset 0 0 0 1.5px color-mix(in srgb,var(--gold) 70%,transparent)}
.bs-chipbtn[aria-pressed="true"]{background:var(--accent);color:#fff;box-shadow:none}
.bs-chipbtn[aria-pressed="true"] small{opacity:.92}
.bs-promo-tag{display:inline-flex;align-items:center;padding:2px 8px;border-radius:999px;background:rgba(76,198,138,.2);color:#7ef0b5;font:700 11.5px/1.3 Prompt,sans-serif}
.bs-link{background:none;border:0;color:var(--ink);text-decoration:underline;text-underline-offset:4px;font-size:13px;cursor:pointer}
.bs-link.muted{color:var(--muted)}
.bs-pkg{display:grid;grid-template-columns:repeat(2,1fr);gap:6px;margin-top:8px}
.bs-pkg button{display:flex;justify-content:space-between;align-items:center;background:var(--card2);border:1.5px solid var(--line);
  border-radius:12px;padding:9px 12px;font-size:13px;color:var(--ink);cursor:pointer}
.bs-pkg button[aria-pressed="true"]{border-color:var(--ink);background:var(--card)}
.bs-pkg b{font:700 13px/1 Prompt,sans-serif;color:var(--gold)}
.bs-methods{border-top:1px solid var(--line)}
.bs-method{width:100%;display:flex;align-items:center;gap:12px;padding:14px 2px;border:0;border-bottom:1px solid var(--line);
  background:none;color:var(--ink);text-align:left;cursor:pointer}
.bs-method:disabled{opacity:.5;cursor:not-allowed}
.bs-radio{width:20px;height:20px;border-radius:50%;border:2px solid var(--soft);flex:none;display:grid;place-items:center}
.bs-method[aria-checked="true"] .bs-radio{border-color:var(--radio,var(--accent))}
.bs-method[aria-checked="true"] .bs-radio::after{content:"";width:10px;height:10px;border-radius:50%;background:var(--radio,var(--accent))}
.bs-method.pp{--radio:#6a5cf5}
html.theme-dark .bs-method.pp{--radio:#8f84ff}
.bs-btn.primary.pp{background:#6a5cf5;box-shadow:0 8px 20px rgba(106,92,245,.35)}
.bs-btn.primary.pp:hover{background:#5a4be6}
html.theme-dark .bs-btn.primary.pp{background:#7a6cff;box-shadow:0 8px 20px rgba(122,108,255,.3)}
html.theme-dark .bs-btn.primary.pp:hover{background:#8b7fff}
.bs-method b{font:700 15px/1.2 Prompt,sans-serif;display:block}
.bs-method span.s{font-size:12px;color:var(--muted)}
.bs-badge{margin-left:auto;font:600 11px/1 Prompt,sans-serif;padding:5px 9px;border-radius:999px;background:var(--bad-bg);color:var(--bad);border:1px solid var(--bad-line)}
.bs-alert{border-radius:16px;padding:12px 14px;font-size:13px;line-height:1.55}
.bs-alert.bad{background:var(--bad-bg);border:1px solid var(--bad-line);color:var(--bad)}
.bs-alert.warn{background:var(--warn-bg);border:1px solid color-mix(in srgb,var(--warn) 30%,transparent);color:var(--warn)}
.bs-alert.good{background:var(--good-bg);border:1px solid color-mix(in srgb,var(--good) 30%,transparent);color:var(--good)}
.bs-alert.info{background:var(--card2);border:1px solid var(--line);color:var(--ink)}
.bs-alert b,.bs-alert strong{font-family:Prompt,sans-serif;font-weight:700}
.bs-btn{width:100%;display:flex;align-items:center;justify-content:center;gap:8px;border:0;border-radius:18px;padding:16px 18px;
  font:700 17px/1.2 Prompt,sans-serif;cursor:pointer;transition:background .15s,transform .05s;text-decoration:none}
.bs-btn:active{transform:translateY(1px)}
.bs-btn.primary{background:var(--accent);color:var(--accent-ink);box-shadow:0 8px 20px color-mix(in srgb,var(--accent) 35%,transparent)}
.bs-btn.primary:hover{background:var(--accent-hover)}
.bs-btn.tmn{background:var(--tmn);color:#fff}
.bs-btn.ghost{background:var(--card2);color:var(--ink);border:1.5px solid var(--line);font-size:15px;padding:13px}
.bs-btn:disabled{opacity:.5;cursor:not-allowed;box-shadow:none}
.bs-trust{display:flex;flex-wrap:wrap;justify-content:center;gap:4px 14px;margin-top:14px;font-size:12px;color:var(--muted)}
.bs-trust span::before{content:"✓ ";color:var(--good);font-weight:700}
.bs-cap{font-size:11.5px;color:var(--muted);text-align:center;letter-spacing:.2px;margin-bottom:6px}
.bs-qrbox{background:var(--card);border:1px solid var(--line);border-radius:22px;padding:16px;text-align:left}
.bs-qrbox .big{font:800 42px/1 Prompt,sans-serif;color:var(--ink)}
.bs-qrbox .big small{font:600 15px/1 Prompt,sans-serif;color:var(--muted);margin-left:6px}
.bs-qr{background:#fff;border-radius:16px;padding:8px;margin:14px auto 0;width:fit-content;overflow:hidden}
.bs-banks{display:grid;grid-template-columns:repeat(3,1fr);gap:6px}
.bs-bank{border:1.5px solid var(--line);background:var(--card2);color:var(--ink);border-radius:12px;padding:9px 4px;
  font:700 13px/1.2 Prompt,sans-serif;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.bs-bank.on{border-color:var(--ink);background:var(--ink);color:var(--card)}
.bs-qr-reveal{position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);padding:12px 12px;border:0;border-radius:14px;
  background:#fff;color:#1c1915;font:700 15px/1.45 Prompt,sans-serif;box-shadow:0 6px 20px rgba(0,0,0,.35);cursor:default;
  width:86%;box-sizing:border-box;
  border:2px solid #1c1915;pointer-events:none;user-select:none;text-align:center}
.bs-timer{text-align:center;font-size:13px;color:var(--muted);margin-top:8px}
.bs-timer b{font:800 16px/1 Prompt,sans-serif;color:var(--ink);margin:0 4px}
.bs-timer.low b{color:var(--bad)}
.bs-code{border:1.5px dashed var(--line);border-radius:18px;padding:12px 14px;display:flex;align-items:center;justify-content:space-between;gap:10px}
.bs-code small{display:block;font-size:11.5px;color:var(--muted)}
.bs-code b{font:800 22px/1.2 Prompt,sans-serif;letter-spacing:1px;color:var(--ink)}
.bs-copy{background:var(--card);border:1.5px solid var(--ink);color:var(--ink);border-radius:12px;padding:7px 12px;font:700 12.5px/1 Prompt,sans-serif;cursor:pointer}
.bs-orderbox{background:var(--card2);border:1px solid var(--line);border-radius:20px;padding:14px 14px 12px;text-align:center;margin-bottom:12px}
.bs-orderbox .t{font:600 17px/1.4 Prompt,sans-serif;color:var(--ink)}
.bs-orderbox .t b{font-weight:800}
.bs-orderbox .t b.id{color:var(--gold)}
.bs-coderow{margin-top:10px;display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:10px;font:600 15px/1.3 Prompt,sans-serif;color:var(--ink)}
.bs-coderow b{font-weight:800;letter-spacing:1px;font-size:18px}
.bs-coderow .bs-copy{background:#f5b81c;border-color:#f5b81c;color:#1c1813;padding:8px 14px;font-size:13.5px}
.bs-codenote{margin-top:6px;font-size:12px;color:var(--muted)}
.bs-steps{list-style:none;padding:0;margin:0;display:grid;gap:12px}
.bs-steps li{display:flex;gap:12px;align-items:flex-start;font-size:13.5px;line-height:1.5;color:var(--ink)}
@keyframes bsMemoPop{0%{opacity:0;transform:translateY(6px) scale(.92)}60%{opacity:1;transform:translateY(-1px) scale(1.03)}100%{opacity:1;transform:none}}
.bs-memo-pop{display:inline-block;animation:bsMemoPop .45s ease-out .35s both}
.bs-memo-why{margin-top:10px;display:grid;gap:6px;font-size:13.5px;line-height:1.4;color:var(--ink)}
.bs-memo-why .row{display:flex;align-items:center;gap:8px;padding:8px 12px;border-radius:12px;background:rgba(255,255,255,.04);border:1px solid var(--line)}
.bs-memo-why .row.good{background:rgba(34,197,94,.12);border-color:rgba(34,197,94,.45)}
.bs-memo-why b{color:var(--good,#22c55e)}
.bs-memo-hint{display:block;margin-top:6px;color:#f5b81c;font-weight:800;line-height:1.5}
.bs-memo-hint b{color:#f5b81c;text-decoration:underline;text-underline-offset:3px}
.bs-steps li i{flex:none;width:22px;height:22px;border-radius:50%;background:var(--ink);color:var(--card);font:700 12px/22px Prompt,sans-serif;text-align:center;font-style:normal}
.bs-verify{margin-top:14px;padding:14px;border-radius:16px;background:var(--card);border:1.5px solid var(--line);color:var(--ink)}
.bs-note{display:flex;align-items:center;gap:8px;margin-top:6px;padding:8px 8px 8px 12px;border:1.5px dashed var(--line);border-radius:12px;background:var(--card)}
.bs-note span{flex:1;min-width:0;font-weight:700;font-size:13px;line-height:1.4;word-break:break-word}
.bs-note-btn{flex:none;padding:7px 14px;border-radius:999px;background:#f5b81c;color:#1c1813;font:700 13px/1.2 Prompt,sans-serif;cursor:pointer;border:0;animation:bs-copy-pulse 1.6s ease-out infinite}
@keyframes bs-copy-pulse{0%,100%{box-shadow:0 0 0 0 rgba(245,184,28,.55)}50%{box-shadow:0 0 0 8px rgba(245,184,28,0)}}
@media (prefers-reduced-motion: reduce){.bs-note-btn{animation:none}}
.bs-row{display:flex;justify-content:space-between;align-items:center;gap:10px;font-size:12.5px;color:var(--muted)}
.bs-modal{position:fixed;inset:0;z-index:50;background:rgba(20,17,13,.55);display:flex;align-items:center;justify-content:center;padding:16px}
.bs-modal .bs-card{width:100%;max-width:400px;max-height:92vh;overflow:auto}
.bs-idbig{font:800 32px/1.1 Prompt,sans-serif;letter-spacing:1px;color:var(--ink)}
.bs-otp{flex:1;min-width:0;background:var(--card);border:1.5px solid var(--line);border-radius:14px;padding:12px 14px;color:var(--ink);
  font:700 20px/1 Prompt,sans-serif;letter-spacing:6px;outline:none}
.bs-otp:focus{border-color:var(--ink)}
.bs-muted{color:var(--muted)}
.bs-gold{color:var(--gold)}
.bs-ink{color:var(--ink)}
.bs-spin{animation:spin 1s linear infinite}
@keyframes spin{to{transform:rotate(360deg)}}
`;

// ปุ่มพระจันทร์ มุมขวาบน: สลับโหมดมืด/สว่าง (จำค่าไว้ในเครื่อง · เริ่มต้นโหมดสว่างแบบดีไซน์ใหม่)
function ThemeToggle({ theme, onToggle }) {
  const dark = theme === 'dark';
  return (
    <button type="button" onClick={onToggle} className="bs-moon" aria-label={dark ? 'สลับเป็นโหมดสว่าง' : 'สลับเป็นโหมดมืด'}>
      <span aria-hidden="true">{dark ? '☀' : '☾'}</span>
    </button>
  );
}

const LINE_OA_URL = 'https://line.me/R/ti/p/@019hqour'; // LINE OA ของร้าน (เพิ่มเพื่อน)
const MESSENGER_URL = 'https://m.me/100079341141775'; // แชทเพจ Facebook BOSS STORE

// หัวการ์ด: โลโก้ BOSS STORE + ปุ่ม LINE + ไฟเขียว 24 ชม. + ปุ่มธีม (ทุกหน้าใช้เหมือนกัน)
// 29 พ.ย. ร้านสั่ง: แท็บ เติมเหรียญ | ฝากขาย ที่หน้าแรก (ขึ้นเฉพาะตอนร้านเปิดฝากขาย)
// ร้านสั่ง: ปิดฝากขาย → แท็บยังอยู่แต่เป็นรูปกุญแจ 🔒 กดไม่ได้
function ModeTabs({ active, sellOpen = true }) {
  return (
    <nav className="bs-tabs" aria-label="เลือกบริการ">
      <a href="/" className={active === 'buy' ? 'on' : ''} aria-current={active === 'buy' ? 'page' : undefined}>🪙 {t('tabBuy')}</a>
      {sellOpen || active === 'sell' ? (
        <a href="/?sell" className={active === 'sell' ? 'on' : ''} aria-current={active === 'sell' ? 'page' : undefined}>💰 {t('tabSell')}</a>
      ) : (
        <span className="lock" role="link" aria-disabled="true" title="ยังไม่เปิดรับฝากขาย">🔒 {t('tabSell')}</span>
      )}
    </nav>
  );
}

function Header({ theme, onToggle, right }) {
  return (
    <div className="bs-head">
      <div className="bs-brandrow">
        <div className="bs-logo"><i aria-hidden="true">B</i>BOSS STORE</div>
      </div>
      <div className="bs-toolrow">
        <a className="bs-line" href={LINE_OA_URL} target="_blank" rel="noopener noreferrer" aria-label="เพิ่มเพื่อน LINE BOSS STORE">
          <span aria-hidden="true">+</span>LINE
        </a>
        {right}
        <LangSwitch />
        {onToggle && <ThemeToggle theme={theme} onToggle={onToggle} />}
      </div>
    </div>
  );
}

// ร้านกด "📎 ขอสลิปยืนยัน 0.10 บาท" ใน Telegram (ร้านสั่ง 14 พ.ย.) → QR 0.10 + บันทึกช่วยจำ + ปุ่มอัปสลิป
// บอทตรวจ: สลิปต้นฉบับ (Slip2Go) + คนโอนคนเดียวกับสลิปแรก แล้วแจ้งร้าน ร้านดูบันทึกช่วยจำแล้วกดส่งเอง
function VerifyBox({ pending, verify, onState }) {
  const canvasRef = useRef(null);
  const verifyStep2Ref = useRef(null);
  const fileRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const locked = verify.state === 'locked' || !(verify.triesLeft > 0);
  const canUpload = !busy && !locked && (verify.state === 'open' || verify.state === 'bad');
  useEffect(() => {
    if (canvasRef.current && verify.qrData) {
      drawQr(canvasRef.current, verify.qrData, qrLabel(pending.game, pending.gameId)).catch(console.error);
    }
  }, [verify.qrData, pending.game, pending.gameId, verify.state === 'ok']);
  const send = async (file) => {
    if (!file) return;
    setBusy(true);
    try {
      const image = await slipToDataUrl(file);
      const r = await fetch('/api/promptpay-slip', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: pending.id, image, verify: true, bank: pending.bank || '', lang: currentLang() }),
      });
      const d = await r.json();
      const nextTries = typeof d.triesLeft === 'number' ? d.triesLeft : verify.triesLeft;
      const nextState = d.status === 'ok' ? 'ok' : (d.status === 'locked' || nextTries <= 0) ? 'locked' : 'bad';
      onState({ ...verify, state: nextState, triesLeft: nextTries, message: d.message || '' });
    } catch {
      onState({ ...verify, state: 'bad', message: 'เชื่อมต่อร้านไม่ได้ชั่วคราว ลองอัปใหม่อีกครั้ง' });
    }
    setBusy(false);
    if (fileRef.current) fileRef.current.value = '';
  };
  if (verify.state === 'ok') {
    return (
      <div className="bs-alert good" style={{ marginTop: 12 }}>
        {verify.message || 'ได้รับสลิปยืนยันแล้ว ✅ ร้านกำลังตรวจ แล้วส่งเหรียญให้'}
      </div>
    );
  }
  const lockedText = `🔒 อัปสลิปไม่ผ่านครบจำนวนครั้งแล้ว\nกรุณาโอน ${Number(verify.amount).toFixed(2)} บาท พร้อมวางบันทึกช่วยจำ แล้วส่งรูปสลิปให้แอดมินทาง LINE / Messenger ด้านบนแทนครับ`;
  return (
    <div className="bs-verify">
      <b>ร้านขอสลิปยืนยันตัวตนเพิ่ม</b>
      <ol className="bs-steps" style={{ marginTop: 8 }}>
        <li><i>1</i><span style={{ flex: 1, minWidth: 0 }}>คัดลอกข้อความนี้
          <SlipNote game={pending.game} gameId={pending.gameId} onCopied={() => scrollStep(verifyStep2Ref)} /></span></li>
        <li ref={verifyStep2Ref}><i>2</i><span>สแกน QR โอน <b>{Number(verify.amount).toFixed(2)} บาท</b><br />จาก<b>บัญชีเดียวกับที่จ่ายครั้งแรก</b></span></li>
        <li><i>3</i><span style={{ flex: 1, minWidth: 0 }}>{MEMO_STEP}<div style={{ width: '100%', marginTop: 6 }}><MemoExample fit amount={verify.amount} selectedGame={pending.game} playerId={pending.gameId} /></div></span></li>
        <li><i>4</i><span>อัปรูปสลิปจากแอปธนาคาร (ห้ามถ่ายจากจอ)</span></li>
      </ol>
      <div className="bs-qr" style={{ marginTop: 10 }}>
        <canvas ref={canvasRef} className="w-56 h-auto block" />
      </div>
      <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => send(e.target.files?.[0])} />
      <button type="button" className="bs-btn primary" style={{ marginTop: 12 }} disabled={!canUpload}
        onClick={() => fileRef.current?.click()}>
        {busy || verify.state === 'checking'
          ? (<><Loader2 className="w-5 h-5 bs-spin" /> กำลังตรวจสลิป...</>)
          : locked
            ? '🔒 อัปครบจำนวนครั้งแล้ว — ส่งสลิปในแชตแทน'
            : `อัปโหลดสลิป ${Number(verify.amount).toFixed(2)} บาท`}
      </button>
      {locked ? (
        <div className="bs-alert bad" style={{ marginTop: 10, whiteSpace: 'pre-line', textAlign: 'left', lineHeight: 1.55 }}>
          {verify.message && verify.message.includes('ครบ') ? verify.message : lockedText}
        </div>
      ) : verify.state === 'bad' && verify.message ? (
        <div className="bs-alert bad" style={{ marginTop: 10, whiteSpace: 'pre-line', textAlign: 'left', lineHeight: 1.55 }}>
          {verify.message}
          {verify.triesLeft > 0 ? `\n(อัปสลิปใบใหม่ได้อีก ${verify.triesLeft} ครั้ง)` : ''}
        </div>
      ) : null}
    </div>
  );
}

// พร้อมเพย์ธนาคารร้าน: สแกนจ่าย → อัปโหลดสลิป → บอทตรวจสลิปกับธนาคาร (Slip2Go) แล้วส่งเหรียญ

// 18 พ.ย.: ตัวอย่างแอนิเมชันวิธีวางข้อความในช่อง "บันทึกช่วยจำ" ของแอปธนาคาร
function MemoExample({ amount = 20, selectedGame = 'royal', playerId = '4873176', fit = false }) {
  const [step, setStep] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setStep((p) => (p + 1) % 3), 1800);
    return () => clearInterval(timer);
  }, []);

  const memoText = `เติม ${selectedGame === 'siam' ? 'Siam' : 'Royal'} ไอดี ${playerId || '4873176'} เพจ BOSS STORE`;

  return (
    <div className="my-2 flex w-full flex-col items-center select-none">
      <div className="mb-2 text-[12.5px] font-bold" style={{ color: 'var(--muted)' }}>📱 ตัวอย่างหน้าจอตอนโอนในแอปธนาคาร</div>
      <div className={`relative ${fit ? 'w-full max-w-[285px]' : 'w-[285px]'} shrink-0 rounded-[36px] border-[4px] border-zinc-500 bg-zinc-900 p-2 shadow-2xl`}>
        {/* 20 พ.ย. ร้านสั่ง: จอในมือถือเป็นโหมดสว่างแบบแอปธนาคารจริง (โหมดมืดกลืนกับเว็บ ลูกค้าดูไม่ออก) */}
        <div className="relative overflow-hidden rounded-[28px] bg-[#FFFFFF] pb-3">
          <div className="px-3 pt-2 pb-2 border-b border-zinc-200">
            <div className="mx-auto mb-2 h-4 w-24 rounded-full bg-black" />
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium text-zinc-500">‹</span>
              <span className="text-xs font-bold text-zinc-900">ยืนยันการโอนเงิน</span>
              <span className="rounded bg-[#113566] px-1.5 py-0.5 text-[8.5px] font-extrabold tracking-wide text-white">PromptPay</span>
            </div>
          </div>

          <div className="px-3 pt-2.5">
          <div className="mb-2.5 rounded-xl border border-zinc-200 bg-zinc-50 p-2.5 text-[11px]">
            <div className="mb-2 text-center">
              <div className="text-[10px] text-zinc-500">จำนวนเงิน</div>
              <div className="text-xl font-extrabold text-zinc-900">{Number(amount || 20).toFixed(2)} <span className="text-xs font-semibold">บาท</span></div>
            </div>
            <div className="space-y-1.5 border-t border-zinc-200 pt-2">
              <div className="flex justify-between">
                <span className="text-zinc-500">ไปยัง</span>
                <span className="font-bold text-zinc-900">บอส สโตร์</span>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-500">พร้อมเพย์</span>
                <span className="text-zinc-700">XXX-XXX-1209</span>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-500">ค่าธรรมเนียม</span>
                <span className="text-zinc-700">0.00 บาท</span>
              </div>
            </div>
          </div>

          <div className="relative my-2">
            <div
              className={`rounded-xl border-2 bg-white p-2.5 transition-all duration-300 ${
                step === 2
                  ? 'border-emerald-500 shadow-[0_0_14px_rgba(16,185,129,0.35)]'
                  : 'border-amber-400 shadow-[0_0_14px_rgba(245,158,11,0.35)]'
              }`}
            >
              <div className="mb-1.5 flex items-center justify-between">
                <span className="text-[11px] font-semibold text-zinc-700">บันทึกช่วยจำ (Memo)</span>
                {step === 2 && (
                  <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[9px] font-bold text-emerald-700">
                    ✓ วางเรียบร้อย
                  </span>
                )}
              </div>

              <div
                className={`absolute top-[26px] right-4 z-20 transition-all duration-200 ${
                  step === 1 ? 'scale-100 opacity-100' : 'scale-75 opacity-0 pointer-events-none'
                }`}
              >
                <div className="relative rounded-md bg-zinc-800 px-2.5 py-0.5 text-[11px] font-extrabold text-white shadow-lg">
                  วาง (Paste)
                  <div className="absolute -bottom-1 right-4 h-2 w-2 rotate-45 bg-zinc-800" />
                </div>
              </div>

              <div className={`relative h-[48px] shrink-0 rounded-lg border px-2.5 py-1.5 text-xs leading-tight flex items-center overflow-hidden transition-colors duration-300 ${
                step === 2 ? 'border-emerald-400 bg-emerald-50' : 'border-zinc-300 bg-zinc-50'}`}>
                {step === 0 && (
                  <span className="text-zinc-400 flex items-center gap-1 text-[11px]">
                    <span className="inline-block h-3.5 w-0.5 bg-zinc-400 animate-pulse" />
                    <span>แตะช่องนี้</span>
                    <span className="inline-block animate-bounce text-base">👆</span>
                  </span>
                )}
                {step >= 1 && (
                  // จังหวะ 2: กด "วาง" แล้วข้อความจริงของออเดอร์เด้งเข้าช่อง · จังหวะ 3: ค้างไว้ + กรอบเขียว
                  <span key={step === 1 ? 'pop' : 'stay'}
                    className={`font-semibold text-[11px] leading-tight text-zinc-900 ${step === 1 ? 'bs-memo-pop' : ''}`}>{memoText}</span>
                )}
              </div>
            </div>

            <div
              className={`absolute right-2 -bottom-3 z-20 flex items-center transition-transform duration-300 ${
                step === 2 ? 'scale-95' : 'scale-100 animate-pulse'
              }`}
            >
              <div className="h-0 w-0 border-y-[12px] border-y-transparent border-r-[14px] border-r-yellow-400 drop-shadow" />
              <div className="rounded-lg bg-gradient-to-r from-yellow-400 via-amber-500 to-orange-600 px-2.5 py-1 text-[11px] font-extrabold leading-tight text-zinc-950 shadow-lg border border-yellow-300/60">
                {step === 2 ? 'เรียบร้อย!' : (<>วางข้อความ<br />ตรงนี้!</>)}
              </div>
            </div>
          </div>

          <div
            className={`mt-4 rounded-lg py-2 text-center text-xs font-bold transition-colors duration-300 ${
              step === 2 ? 'bg-[#1f7a5c] text-white shadow-md' : 'bg-zinc-300 text-zinc-500'
            }`}
          >
            ยืนยัน
          </div>

          <div className="mx-auto mt-2.5 h-1 w-24 rounded-full bg-zinc-400" />
          </div>
        </div>
      </div>
    </div>
  );
}

function BankPromptPayCard({ pending, onDone, onCancel }) {
  const canvasRef = useRef(null);
  const fileRef = useRef(null);
  // idle = รอโอน/อัปโหลด, checking = กำลังตรวจ, paid, review = ร้านตรวจไอดีใหม่, locked
  const [status, setStatus] = useState('idle');
  const [bonus, setBonus] = useState(0);
  const [verify, setVerify] = useState(null);
  const [nightApprove, setNightApprove] = useState(() => (
    pending.night_mode && pending.approve_resume_at
      ? { resumeAt: pending.approve_resume_at, start: pending.night_start || '03:00', end: pending.night_end || '09:00' }
      : null
  ));
  // กดคัดลอกบันทึกแล้ว → ค่อยโชว์ QR (เบลอไว้ก่อน ร้านสั่ง 18 พ.ย.) + ปุ่มบันทึกภาพ QR · จำต่อออเดอร์ (รีเฟรชไม่ต้องกดใหม่)
  const copiedKey = `bossstore_copied_${pending.id}`;
  const [noteCopied, setNoteCopiedRaw] = useState(() => {
    try { return localStorage.getItem(copiedKey) === '1'; } catch { return false; }
  });
  const setNoteCopied = (v) => {
    setNoteCopiedRaw(v);
    try { if (v) localStorage.setItem(copiedKey, '1'); } catch { /* ข้ามได้ */ }
  };
  const copyAndReveal = async () => {
    await copyToClipboard(slipNote(pending.game, pending.gameId));
    setNoteCopied(true);
  };
  const [msg, setMsg] = useState('');
  const [msgBad, setMsgBad] = useState(false);
  // QR ใช้ได้ 10 นาที (กันเซฟ QR ไว้ให้คนอื่นจ่ายทีหลัง) หมดแล้วยังอัปโหลดสลิปได้ถ้าโอนไปแล้ว
  const qrDeadline = (pending.qrExpiresAt || pending.expiresAt) * 1000;
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  // ร้านสั่ง 18 พ.ย.: ธนาคารยังไม่พบรายการ/ระบบตรวจล่ม → พักปุ่มอัปสลิป 45 วิ (จำในเครื่อง รีเฟรชไม่รีเซ็ต)
  const coolKey = `bossstore_cool_${pending.id}`;
  const [coolUntil, setCoolUntilRaw] = useState(() => {
    try { return Number(localStorage.getItem(coolKey)) || 0; } catch { return 0; }
  });
  const startCooldown = (sec) => {
    const s = Number(sec) || 0;
    if (s <= 0) return;
    const until = Date.now() + s * 1000;
    setCoolUntilRaw(until);
    try { localStorage.setItem(coolKey, String(until)); } catch { /* ข้ามได้ */ }
  };
  const coolLeft = Math.max(0, Math.ceil((coolUntil - now) / 1000));
  const secondsLeft = Math.max(0, Math.ceil((qrDeadline - now) / 1000));
  const qrExpired = secondsLeft === 0;
  // เอฟเฟกต์ปุ่มอัปโหลดเด้ง/กะพริบตั้งแต่เปิดหน้านี้เลย (ลูกค้าบางคนโอนแล้วไม่รู้ว่าต้องอัปโหลดสลิป)
  const qrCreatedMs = pending.qrExpiresAt ? (pending.qrExpiresAt - 10 * 60) * 1000 : 0;
  const nudgeUpload = qrCreatedMs > 0;

  // ลูกค้าสลับไปแอปธนาคารแล้วกลับมา (หน้าเว็บถูกซ่อน ≥ 5 วิ) → ป๊อปอัปกลางจอพร้อมปุ่มเลือกสลิป
  const [returnPrompt, setReturnPrompt] = useState(false);
  const statusRef = useRef(status);
  statusRef.current = status;
  useEffect(() => {
    let hiddenAt = 0;
    const onVis = () => {
      if (document.hidden) {
        hiddenAt = Date.now();
        return;
      }
      if (hiddenAt && Date.now() - hiddenAt >= 5000 && statusRef.current === 'idle') setReturnPrompt(true);
      hiddenAt = 0;
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  useEffect(() => {
    if (!qrExpired && canvasRef.current) drawQr(canvasRef.current, pending.qrData, qrLabel(pending.game, pending.gameId)).catch(console.error);
  }, [pending.qrData, pending.game, pending.gameId, qrExpired]);

  // อัปโหลดแล้วอยู่ระหว่างร้านตรวจ (หรือกลับมาเปิดหน้าใหม่) → ถามสถานะจนส่งเหรียญ
  useStatusPoll(async (isStopped) => {
      try {
        const r = await fetch(`/api/truemoney-status?code=${encodeURIComponent(pending.id)}`);
        const d = await r.json();
        if (isStopped()) return true;
        // 19 พ.ย. ร้านสั่ง: ร้านกดไม่ส่ง/โอนเงินคืนแล้ว → แจ้งแล้วกลับหน้าแรก
        if (d.status === 'cancelled') { alert(d.message || 'รายการนี้ถูกยกเลิก'); onDone(); return true; }
        if (d.status === 'delivered') {
          setBonus(Number(d.bonus) || 0);
          setStatus('delivered');
          savePending(null);
          return true;
        }
        if (d.status === 'paid') setStatus('paid'); // ถามต่อจนบอทส่งเหรียญเสร็จ
        if (d.status === 'review') {
          setStatus((s) => (s === 'checking' ? s : 'review'));
          setNightApprove(d.approve_resume_at
            ? { resumeAt: d.approve_resume_at, start: d.night_start || '03:00', end: d.night_end || '09:00' }
            : null);
        }
        setVerify(d.status === 'review' && d.verify ? d.verify : null); // ร้านกด 📎 ขอสลิปยืนยัน 0.10 บาท
        // บอทกำลังรอธนาคารยืนยันสลิป (ตรวจซ้ำเองทุกไม่กี่นาที)
        if (d.status === 'checking') setStatus((s) => (s === 'checking' ? s : 'bankwait'));
        // บอทตรวจซ้ำเองแล้วไม่ผ่าน / ร้านกด "ขอสลิปใหม่" (ร้านสั่ง 12 พ.ย.) → กลับไปหน้าอัปโหลด
        if (d.status === 'failed') {
          setStatus((s) => (s === 'bankwait' || s === 'review' ? 'idle' : s));
          setMsg(d.message || 'ตรวจสลิปไม่ผ่าน กรุณาทักแชทเพจ BOSS STORE พร้อมสลิป');
          setMsgBad(true);
          if (d.cooldown) startCooldown(d.cooldown);
        }
      } catch {}
      return false;
  }, [pending.id]);

  const upload = async (file) => {
    if (!file) return;
    setStatus('checking');
    setMsg('');
    try {
      const image = await slipToDataUrl(file);
      const r = await fetch('/api/promptpay-slip', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: pending.id, image, bank: pending.bank || '', lang: currentLang() }),
      });
      const d = await r.json();
      setMsg(d.message || '');
      if (d.cooldown) startCooldown(d.cooldown);
      if (d.status === 'paid') {
        setStatus('paid');
        setMsgBad(false);
      } else if (d.status === 'review') {
        setStatus('review');
        setMsgBad(false);
        if (d.approve_resume_at) {
          setNightApprove({ resumeAt: d.approve_resume_at, start: d.night_start || '03:00', end: d.night_end || '09:00' });
        }
      } else if (d.status === 'waiting') {
        setStatus('bankwait');
        setMsgBad(false);
      } else {
        setStatus(d.status === 'locked' ? 'locked' : 'idle');
        setMsgBad(true);
      }
    } catch {
      // อาจส่งถึงร้านแล้วแต่รอผลนานเกิน → หน้านี้ถามสถานะต่อเอง (เปลี่ยนเป็นรอธนาคาร/สำเร็จได้)
      setStatus('idle');
      setMsgBad(true);
      setMsg('ยังไม่ได้รับผลตรวจ รอสักครู่ หน้านี้จะอัปเดตเอง ถ้าผ่านไป 1 นาทีแล้วไม่เปลี่ยน ให้อัปโหลดสลิปใหม่');
    }
    if (fileRef.current) fileRef.current.value = '';
  };

  const [preview, setPreview] = useState(null);
  const step2Ref = useRef(null);
  const saveQr = () =>
    saveQrImage(canvasRef.current, `BOSS-STORE-QR-${pending.amount}baht.png`, setPreview).catch(() =>
      setPreview(canvasRef.current.toDataURL('image/png')),
    );

  const cancel = () => {
    if (!window.confirm('ถ้าโอนเงินไปแล้ว ห้ามยกเลิก ให้กด "อัปโหลดสลิป" แทน\n\nยังไม่ได้โอน และต้องการยกเลิกรายการนี้?')) return;
    savePending(null);
    onCancel();
  };

  const paid = status === 'paid' || status === 'delivered';
  const bankwait = status === 'bankwait';
  const review = status === 'review' || bankwait; // ซ่อน QR/ปุ่มอัปโหลดเหมือนกัน
  const checking = status === 'checking';
  const locked = status === 'locked';

  const money = pending.amount.toLocaleString(undefined, { minimumFractionDigits: 2 });
  return (
    <>
      <style>{NUDGE_CSS}</style>
      {returnPrompt && status === 'idle' && (
        <div className="bs-modal" role="dialog" aria-modal="true" aria-labelledby="return-title">
          <div className="bs-card" style={{ textAlign: 'center' }}>
            <div style={{ fontSize: 44 }} aria-hidden="true">📎</div>
            <h2 id="return-title" className="bs-h2" style={{ marginTop: 6 }}>โอนเสร็จแล้วใช่ไหม?</h2>
            <p className="bs-sub">
              อัปโหลดสลิปเพื่อรับ <b className="bs-gold">{formatChips(pending.chips, pending.game)} เหรียญ</b>
              <br />เข้าไอดี <b className="bs-ink">{pending.gameId}</b>
            </p>
            <button
              type="button"
              autoFocus
              onClick={() => { setReturnPrompt(false); fileRef.current?.click(); }}
              className="bs-btn primary upload-nudge"
              style={{ marginTop: 18 }}
            >
              📎 เลือกสลิปจากแอปธนาคาร
            </button>
            <button type="button" onClick={() => setReturnPrompt(false)} className="bs-link muted" style={{ marginTop: 12 }}>
              ยังไม่ได้โอน
            </button>
          </div>
        </div>
      )}
      <QrPreview src={preview} onClose={() => setPreview(null)} />
      {status === 'delivered' && <DeliveredPopup pending={pending} onOk={onDone} bonus={bonus} />}

      <div className="bs-row" style={{ marginBottom: 12, alignItems: 'center', justifyContent: 'space-between' }}>
        <h1 className="bs-h1" style={{ fontSize: 28 }}>
          {paid ? 'กำลังส่งเหรียญ' : review ? 'รอตรวจสอบ' : 'สแกนจ่าย'}
        </h1>
        {review && !bankwait && (
          <span className="bs-badge" style={{ marginLeft: 8, background: 'var(--warn-bg)', color: 'var(--warn)', borderColor: 'color-mix(in srgb,var(--warn) 40%,transparent)' }}>
            {nightApprove ? `🌙 รอบเช้า ${nightApprove.end || '09:00'} น.` : 'ต้องทักแอดมิน'}
          </span>
        )}
      </div>
      {review && !bankwait ? (
        <div className="bs-qrbox" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, padding: '12px 14px' }}>
          <div>
            <div style={{ fontWeight: 700, fontSize: 14 }}>{gameOf(pending.game).short} · ไอดี {pending.gameId}</div>
            <div className="bs-gold" style={{ font: '700 13.5px/1.35 Prompt,sans-serif', marginTop: 2 }}>{formatChips(pending.chips, pending.game)} เหรียญ ({money} บาท)</div>
          </div>
          <span className="bs-muted" style={{ font: '700 13px/1 Prompt,sans-serif' }}>#{pending.id}</span>
        </div>
      ) : (<>
      <OrderBox pending={pending} visible={status !== 'idle' || !!msg} review={false}
        fallbackAt={pending.qrExpiresAt ? (pending.qrExpiresAt - 10 * 60 + 3 * 60) * 1000 : 0} />

      <div className="bs-qrbox">
        <div className="bs-muted" style={{ fontSize: 12.5 }}>{t('payAmount')} ({t('mustMatch')})</div>
        <div className="big">{money}<small>{t('bahtUnit')}</small></div>
        <div className="bs-gold" style={{ font: '700 14px/1.4 Prompt,sans-serif' }}>{formatChips(pending.chips, pending.game)} เหรียญ</div>
        {!paid && !review && !qrExpired && (
          <>
            <div className="bs-qr" style={{ position: 'relative' }}>
              <canvas ref={canvasRef} className="w-60 h-auto sm:w-64 block"
                style={noteCopied ? undefined : { filter: 'blur(9px)', pointerEvents: 'none', userSelect: 'none' }}
                aria-hidden={!noteCopied} />
              {!noteCopied && (
                // ร้านสั่ง 18 พ.ย.: เป็นแค่ป้าย กดไม่ได้ (ลูกค้าต้องกดคัดลอกที่ข้อ 1 เอง)
                <div className="bs-qr-reveal" aria-hidden="true">
                  กดปุ่ม 'คัดลอก'<br />สีเหลืองด้านล่าง<br />เพื่อปลดล็อก QR
                </div>
              )}
            </div>
            <p className={`bs-timer ${secondsLeft <= 60 ? 'low' : ''}`}>
              เหลือ<b>{Math.floor(secondsLeft / 60)}:{String(secondsLeft % 60).padStart(2, '0')}</b>{t('qrExpiresIn')}
            </p>
            {noteCopied && (
              <button type="button" onClick={saveQr} className="bs-btn" style={{ marginTop: 6, width: '100%' }}>📥 {t('saveQr')}</button>
            )}
          </>
        )}
        {!paid && !review && qrExpired && (
          <div className="bs-alert bad" style={{ marginTop: 12, textAlign: 'center' }}>
            <b>{t('qrExpiredTitle')}</b>
            <div style={{ fontSize: 12, marginTop: 4 }}>{t('qrExpiredHint')}</div>
            <button type="button" onClick={() => { savePending(null); onCancel(); }} className="bs-btn ghost" style={{ marginTop: 10 }}>
              สร้าง QR ใหม่
            </button>
          </div>
        )}
      </div>
      </>)}

      <div style={{ marginTop: 16 }}>
        {paid ? (
          <div className="bs-alert good" style={{ display: 'flex', gap: 8 }}>
            <CheckCircle2 className="w-5 h-5 shrink-0" />
            <span>{t('sendingCoins')}</span>
          </div>
        ) : review && !bankwait ? (
          <FirstReviewBox pending={pending} verify={verify} onState={setVerify} nightApprove={nightApprove} />
        ) : review ? (
          <div className="bs-alert warn" style={{ display: 'flex', gap: 8 }}>
            <Loader2 className="w-5 h-5 shrink-0 bs-spin" />
            <span>
              {bankwait
                ? `${t('waitBank')}`
                : msg && !msgBad
                  ? msg
                  : `✅ ${t('paidReview')}`}
              <br />{t('noReupload')}
            </span>
          </div>
        ) : (
          <>
            <ol className="bs-steps">
              {!qrExpired && (
                <li><i>1</i><span style={{ flex: 1, minWidth: 0 }}>{t('step1a')}
                  <br /><b style={{ color: 'var(--red, #dc2626)' }}>{t('step1b')}</b>
                  <SlipNote game={pending.game} gameId={pending.gameId} onCopied={() => { setNoteCopied(true); scrollStep(step2Ref); }} />
                  {/* 20 พ.ย. ร้านสั่ง: บอทอ่านบันทึกจากสลิปเอง ไอดีใหม่ใส่ถูก = ส่งเลย ไม่ต้องรอร้าน → บอกลูกค้าให้อยากใส่ */}
                  <div className="bs-memo-why">
                    <div className="row good"><span>✅</span><span>ใส่บันทึก → <b>ได้เหรียญทันที</b></span></div>
                    <div className="row"><span>⏳</span><span>ไม่ใส่บันทึก → รอร้านตรวจ</span></div>
                  </div></span></li>
              )}
              <li ref={step2Ref}><i>{qrExpired ? 1 : 2}</i><span>{t('step2')} (<b>{money} บาท</b>)<br />
                <span className="bs-memo-hint">{t('memoHint')} <b>"บันทึกช่วยจำ"</b></span>
            <MemoExample amount={pending.amount} selectedGame={pending.game} playerId={pending.gameId} /></span></li>
              <li><i>{qrExpired ? 2 : 3}</i><span>{t('step3')}<br />เพื่อ<b style={{ color: 'var(--good, #22c55e)' }}>{t('step3b')}</b></span></li>
            </ol>
            <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => upload(e.target.files?.[0])} />
            {/* ร้านสั่ง 18 พ.ย.: ซ่อนปุ่มอัปสลิปจนกดคัดลอกข้อความ (QR หมดอายุ/เคยอัปแล้วมีข้อความผล = โชว์เสมอ เผื่อโอนไปแล้ว) */}
            {noteCopied || qrExpired || checking || locked || msg ? (<>
              {/* ร้านสั่ง 18 พ.ย.: ลด 400001 (ลูกค้าถ่ายรูปจอ/ครอปสลิป อ่าน QR ไม่ได้) */}
              <div className="bs-alert bad" style={{ marginTop: 18, textAlign: 'center', fontWeight: 700 }}>{t('uploadShot')}</div>
              <button
                type="button"
                disabled={checking || locked || coolLeft > 0}
                onClick={() => fileRef.current?.click()}
                className={`bs-btn primary ${nudgeUpload && !checking && !locked && !coolLeft ? 'upload-nudge' : ''}`}
                style={{ marginTop: 10 }}
              >
                {checking ? (<><Loader2 className="w-5 h-5 bs-spin" /> {t('checkingSlip')}</>)
                  : coolLeft > 0 ? `⏳ ${t('uploadCool')} 0:${String(coolLeft).padStart(2, '0')}`
                  : t('upload')}
              </button>
            </>) : (
              <button type="button" onClick={copyAndReveal} className="bs-btn ghost" style={{ marginTop: 18 }}>
                {/* 20 พ.ย. ร้านสั่ง: ตัดบรรทัดตรงวรรค ไม่ให้คำขาดกลาง */}
                📋 กดคัดลอกข้อความข้อ 1 ก่อน<br />แล้วปุ่มอัปโหลดสลิปจะขึ้น
              </button>
            )}
            {msg && (
              <div className={`bs-alert ${msgBad ? 'bad' : 'good'}`} style={{ marginTop: 10, textAlign: 'center' }}>{msg}</div>
            )}
            <p className="bs-cap" style={{ marginTop: 10, lineHeight: 1.6 }}>
              {t('uploadHint')}
              <br />{t('uploadHint2')}
            </p>
          </>
        )}
      </div>

      <div className="bs-row" style={{ marginTop: 14, borderTop: '1px solid var(--line)', paddingTop: 12 }}>
        {paid || review ? (
          <>
            {/* 20 พ.ย. ร้านสั่ง: เอาปุ่มกลับหน้าแรกออก (ลูกค้ากดแล้วหลุดจากออเดอร์ที่รอตรวจ) */}
            <span>{review && !bankwait && nightApprove
              ? `หน้านี้จะอัปเดตอัตโนมัติเมื่อแอดมินอนุมัติรอบเช้า ${nightApprove.end || '09:00'} น.`
              : 'ติดปัญหาเรื่องเหรียญ แจ้งเพจพร้อมรหัสด้านบน'}</span>
          </>
        ) : (
          <>
            <button onClick={cancel} className="bs-link muted">{t('cancelEdit')}</button>
          </>
        )}
      </div>
    </>
  );
}

// ทรูมันนี่: กดเปิดแอป (มือถือ) หรือสแกน QR ลิงก์ (คอม) ยอดและข้อความถูกกรอกให้แล้ว
function TrueMoneyCard({ pending, onDone, onCancel }) {
  const canvasRef = useRef(null);
  const [status, setStatus] = useState('waiting');
  const [bonus, setBonus] = useState(0);
  const isNewTmn = pending.verified === false;
  // ไอดีใหม่: ร้านส่ง OTP ไปที่เบอร์ทรูมันนี่ที่โอน ลูกค้ากรอกแล้วได้เหรียญทันที
  const [otpInfo, setOtpInfo] = useState(null);
  const [otp, setOtp] = useState('');
  const [otpMsg, setOtpMsg] = useState('');
  const [otpBusy, setOtpBusy] = useState(false);
  const [nightApprove, setNightApprove] = useState(() => (
    pending.night_mode && pending.approve_resume_at
      ? { resumeAt: pending.approve_resume_at, start: pending.night_start || '03:00', end: pending.night_end || '09:00' }
      : null
  ));

  const otpCall = async (action) => {
    setOtpBusy(true);
    try {
      const r = await fetch('/api/truemoney-otp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: pending.id, action, otp }),
      });
      const d = await r.json();
      setOtpMsg(d.message || '');
      if (d.status === 'ok' && action === 'verify') setStatus('paid');
      if (action === 'resend' && d.status === 'ok') setOtp('');
    } catch {
      setOtpMsg('เชื่อมต่อไม่ได้ กรุณาลองใหม่');
    }
    setOtpBusy(false);
  };

  // QR แบบเดียวกับ PromptPay (มีป้ายแดงตรงกลาง)
  useEffect(() => {
    if (canvasRef.current) drawQr(canvasRef.current, pending.url, qrLabel(pending.game, pending.gameId)).catch(console.error);
  }, [pending.url, pending.game, pending.gameId]);

  // ถามบอทว่าเงินเข้าหรือยัง (บอทยืนยันกับ TrueMoney แล้วถึงตอบว่าจ่ายแล้ว)
  useStatusPoll(async (isStopped) => {
      try {
        const r = await fetch(`/api/truemoney-status?code=${encodeURIComponent(pending.id)}`);
        const d = await r.json();
        if (isStopped()) return true;
        if (d.status === 'cancelled') { alert(d.message || 'รายการนี้ถูกยกเลิก'); onDone(); return true; }
        if (d.status === 'delivered') {
          setBonus(Number(d.bonus) || 0);
          setStatus('delivered');
          savePending(null);
          return true;
        }
        if (d.status === 'paid') setStatus('paid'); // ถามต่อจนบอทส่งเหรียญเสร็จ
        else if (d.status === 'review') { // จ่ายแล้ว รอยืนยัน → ถามต่อจนส่งจริง
          setStatus('review');
          setOtpInfo(d.otp ? { phone: d.phone } : null);
          setNightApprove(d.approve_resume_at
            ? { resumeAt: d.approve_resume_at, start: d.night_start || '03:00', end: d.night_end || '09:00' }
            : null);
        }
      } catch {}
      return false;
  }, [pending.id]);

  const paid = status === 'paid' || status === 'delivered';
  const review = status === 'review';
  const showFirstReview = review && !otpInfo;

  return (
    <>
      {status === 'delivered' && <DeliveredPopup pending={pending} onOk={onDone} bonus={bonus} />}
      <div className="bs-row" style={{ marginBottom: 12, alignItems: 'center', justifyContent: 'space-between' }}>
        <h1 className="bs-h1" style={{ fontSize: 28 }}>{paid ? 'กำลังส่งเหรียญ' : showFirstReview || review ? 'รอตรวจสอบ' : 'โอนทรูมันนี่'}</h1>
        {showFirstReview && (
          <span className="bs-badge" style={{ marginLeft: 8, background: 'var(--warn-bg)', color: 'var(--warn)', borderColor: 'color-mix(in srgb,var(--warn) 40%,transparent)' }}>
            {nightApprove ? `🌙 รอบเช้า ${nightApprove.end || '09:00'} น.` : 'ต้องทักแอดมิน'}
          </span>
        )}
      </div>
      {showFirstReview ? (
        <div className="bs-qrbox" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, padding: '12px 14px' }}>
          <div>
            <div style={{ fontWeight: 700, fontSize: 14 }}>{gameOf(pending.game).short} · ไอดี {pending.gameId}</div>
            <div className="bs-gold" style={{ font: '700 13.5px/1.35 Prompt,sans-serif', marginTop: 2 }}>{formatChips(pending.chips, pending.game)} เหรียญ ({pending.amount.toLocaleString(undefined, { minimumFractionDigits: 2 })} บาท)</div>
          </div>
          <span className="bs-muted" style={{ font: '700 13px/1 Prompt,sans-serif' }}>#{pending.id}</span>
        </div>
      ) : (<>
      <OrderBox
        pending={pending}
        visible={status !== 'waiting'}
        fallbackAt={pending.expiresAt ? (pending.expiresAt - 30 * 60 + 3 * 60) * 1000 : 0}
      />

      <div className="bs-qrbox">
        <div className="bs-muted" style={{ fontSize: 12.5 }}>ยอดโอน</div>
        <div className="big">{pending.amount.toLocaleString(undefined, { minimumFractionDigits: 2 })}<small>บาท</small></div>
        <div className="bs-gold" style={{ font: '700 14px/1.4 Prompt,sans-serif' }}>{formatChips(pending.chips, pending.game)} เหรียญ</div>
      </div>
      </>)}

      <div style={{ marginTop: 16 }}>
        {paid ? (
          <div className="bs-alert good" style={{ display: 'flex', gap: 8 }}>
            <CheckCircle2 className="w-5 h-5 shrink-0" />
            <span>ได้รับเงินแล้ว ระบบกำลังส่งเหรียญเข้าไอดีของคุณ (ปกติไม่เกิน 2–3 นาที)</span>
          </div>
        ) : review && otpInfo ? (
          <div className="bs-alert info">
            <b>ได้รับเงินแล้ว ✅ ยืนยันตัวตนครั้งแรก</b>
            <p className="bs-muted" style={{ fontSize: 12.5, marginTop: 4 }}>
              ร้านส่งรหัส 6 หลักทาง SMS ไปที่เบอร์ทรูมันนี่ที่โอน ({otpInfo.phone}) กรอกรหัสเพื่อรับเหรียญทันที
            </p>
            <p style={{ fontSize: 12.5, marginTop: 6, color: 'var(--warn)' }}>
              ⚠️ ถ้ามีคนอื่นขอรหัสนี้จากคุณ หรือคุณไม่ได้กำลังเติมเกมให้ไอดีของตัวเอง ห้ามให้รหัส = มิจฉาชีพ
            </p>
            <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
              <input
                type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={6}
                value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))}
                placeholder="รหัส 6 หลัก" aria-label="รหัส OTP 6 หลัก" className="bs-otp"
              />
              <button type="button" disabled={otpBusy || otp.length !== 6} onClick={() => otpCall('verify')}
                      className="bs-btn primary" style={{ width: 'auto', padding: '12px 18px', fontSize: 15 }}>
                ยืนยัน
              </button>
            </div>
            {otpMsg && <p style={{ fontSize: 12.5, marginTop: 8 }}>{otpMsg}</p>}
            <button type="button" disabled={otpBusy} onClick={() => otpCall('resend')} className="bs-link" style={{ marginTop: 8, fontSize: 12 }}>
              ไม่ได้รับ SMS? ขอรหัสใหม่
            </button>
          </div>
        ) : showFirstReview ? (
          <FirstReviewBox pending={pending} nightApprove={nightApprove} />
        ) : (
          <>
            {isNewTmn && (
              pending.night_mode ? (
                <NewCustomerNightBanner start={pending.night_start || '03:00'} end={pending.night_end || '09:00'} style={{ marginBottom: 12 }} />
              ) : (
                <div className="bs-alert warn" style={{ fontSize: 12.5, marginBottom: 12 }}>
                  <b>📌 ไอดีนี้เติมครั้งแรก (ยืนยันตัวตนครั้งเดียว)</b><br />
                  โอนเงินในแอป TrueMoney เสร็จแล้ว <b>กรุณากลับมาหน้านี้เพื่อทักแอดมินรับเหรียญ</b> (ครั้งต่อไปจากเบอร์เดิม เหรียญเข้าอัตโนมัติ)
                </div>
              )
            )}
            <ol className="bs-steps">
              <li><i>1</i><span>กดปุ่มด้านล่าง เปิดแอปทรูมันนี่ (ยอดและข้อความกรอกไว้ให้แล้ว)</span></li>
              <li><i>2</i><span>ห้ามแก้<b>จำนวนเงิน</b>และ<b>ข้อความ</b> ในหน้าโอน ไม่งั้นระบบจับคู่ออเดอร์ไม่ได้</span></li>
              <li><i>3</i><span>{isNewTmn
                ? <>โอนเสร็จ <b>กลับมาหน้านี้</b> เพื่อคัดลอกข้อความและทักแอดมินรับเหรียญ</>
                : 'โอนเสร็จ กลับมาหน้านี้ เหรียญเข้าอัตโนมัติ'}</span></li>
            </ol>
            <a href={pending.url} target="_blank" rel="noopener noreferrer" className="bs-btn tmn" style={{ marginTop: 18 }}>
              เปิดแอป TrueMoney เพื่อโอน <ArrowRight className="w-4 h-4" />
            </a>
            <p className="bs-cap" style={{ marginTop: 14 }}>ใช้คอมอยู่? สแกน QR นี้ด้วยกล้องมือถือ</p>
            <div className="bs-qr" style={{ marginTop: 4 }}>
              <canvas ref={canvasRef} className="w-56 h-auto sm:w-60 block" />
            </div>
            <p className="bs-sub" style={{ display: 'flex', alignItems: 'center', gap: 8, justifyContent: 'center', marginTop: 12 }}>
              <Loader2 className="w-5 h-5 bs-spin" /> รอการโอนเงิน...
            </p>
          </>
        )}
      </div>

      <div className="bs-row" style={{ marginTop: 14, borderTop: '1px solid var(--line)', paddingTop: 12 }}>
        {paid || review ? (
          <>
            <span>{showFirstReview && nightApprove
              ? `หน้านี้จะอัปเดตอัตโนมัติเมื่อแอดมินอนุมัติรอบเช้า ${nightApprove.end || '09:00'} น.`
              : 'ติดปัญหาเรื่องเหรียญ แจ้งเพจพร้อมรหัสด้านบน'}</span>
          </>
        ) : (
          <>
            <span>โอนแล้วไม่ขึ้นใน 3 นาที ทักเพจพร้อมรหัสด้านบน</span>
            <button
              type="button"
              onClick={() => {
                if (!window.confirm('ถ้าโอนเงินในแอปทรูมันนี่ไปแล้ว ห้ามยกเลิก ให้รอสักครู่หรือทักเพจพร้อมรหัสด้านบน\n\nยังไม่ได้โอน และต้องการยกเลิกรายการนี้?')) return;
                savePending(null);
                onCancel();
              }}
              className="bs-link muted"
            >
              ยกเลิก
            </button>
          </>
        )}
      </div>
    </>
  );
}

const METHODS = [
  { key: 'promptpay', label: 'PromptPay', sub: 'สแกน QR แอปธนาคาร' },
  { key: 'truemoney', label: 'TrueMoney', sub: 'โอนผ่านแอปทรูมันนี่' },
];

// ---- 28 พ.ย. ร้านสั่ง: หน้า "ขายเหรียญให้ร้าน" (ฝากขาย) เปิดที่ /?sell · ปิดอยู่จนร้านเปิด web_sell ที่คอมร้าน ----
// แบบเดียวกับร้านอื่นที่ร้านส่งมาดู: ปุ่มแพ็ก · กล่องไอดีร้าน+คัดลอก · กติกาเกม · ราคาตัวใหญ่ · โอนก่อนแล้วกดส่ง
// ครั้งแรก: ชื่อ/เบอร์/เลขบัตร/บัญชีรับเงิน(ล็อก)/ไอดีเพิ่ม · รูปเดียว "บัตรตัวจริง + กระดาษเขียนมือ" (มีปุ่มดูตัวอย่าง)
//          อายุ 18+ · ยินยอม PDPA แยก · ยอมรับเงื่อนไขฝากขาย · หน้าทวนข้อมูลก่อนยืนยัน
const SELL_NOTE = 'ใช้สำหรับฝากขายเหรียญกับ BOSS STORE เท่านั้น';

function thaiIdOk(v) {
  const d = String(v || '').replace(/\D/g, '');
  if (d.length !== 13) return false;
  let s = 0;
  for (let i = 0; i < 12; i++) s += Number(d[i]) * (13 - i);
  return (11 - (s % 11)) % 10 === Number(d[12]);
}

function sellCoins(text) {
  const m = String(text || '').trim().match(/^([\d,]+(?:\.\d+)?)\s*([mMkK])?$/);
  if (!m) return 0;
  let n = Number(m[1].replace(/,/g, ''));
  if (/m/i.test(m[2] || '')) n *= 1_000_000; else if (/k/i.test(m[2] || '')) n *= 1_000;
  return n > 0 ? Math.round(n) : 0;
}

const fmtM = (coins) => `${Number((coins / 1_000_000).toFixed(2)).toLocaleString()}M`;
const fmtBaht = (v) => Number(v).toLocaleString(undefined, { maximumFractionDigits: 2 });

async function saveSlipImage(src, filename, showPreview) {
  const mobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  try {
    const res = await fetch(src);
    const blob = await res.blob();
    if (!mobile) {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      return;
    }
    const file = new File([blob], filename, { type: blob.type || 'image/jpeg' });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file] });
      return;
    }
  } catch (e) {
    if (e && e.name === 'AbortError') return;
  }
  showPreview(src);
}

function SlipPreview({ src, onClose }) {
  if (!src) return null;
  return (
    <div
      className="fixed inset-0 z-50 bg-black/85 flex flex-col items-center justify-center px-4"
      role="dialog"
      aria-modal="true"
      aria-label="บันทึกรูปสลิป"
      onClick={onClose}
    >
      <img src={src} alt="สลิปโอนเงิน" className="max-w-xs w-full max-h-[75vh] object-contain bg-white rounded-2xl p-2" onClick={(e) => e.stopPropagation()} />
      <p className="mt-4 text-white text-center font-bold">กดค้างที่รูป แล้วเลือก "บันทึกรูปภาพ"</p>
      <button type="button" onClick={onClose} className="mt-4 text-white underline underline-offset-4">ปิด</button>
    </div>
  );
}

// ภาพตัวอย่าง: บัตรประชาชนตัวจริง + กระดาษขาวเขียนมือ ในรูปเดียว (วาดเป็น SVG ไม่มีข้อมูลคนจริง)
function SellExample() {
  return (
    <svg viewBox="0 0 360 250" width="100%" role="img" aria-label="ตัวอย่างรูป: บัตรประชาชนวางคู่กระดาษเขียนมือ" style={{ display: 'block', borderRadius: 14 }}>
      <rect width="360" height="250" fill="#8a6e52" />
      <rect x="0" y="0" width="360" height="250" fill="url(#wood)" opacity=".25" />
      <defs><pattern id="wood" width="40" height="8" patternUnits="userSpaceOnUse"><path d="M0 4 Q10 0 20 4 T40 4" stroke="#5e4834" fill="none" /></pattern></defs>
      <g transform="rotate(-4 105 110)">
        <rect x="18" y="40" width="185" height="118" rx="9" fill="#e4eef8" stroke="#9fb4cc" />
        <rect x="18" y="40" width="185" height="22" rx="9" fill="#2d5b94" />
        <text x="30" y="56" fontSize="10" fill="#fff" fontWeight="700">บัตรประจำตัวประชาชน</text>
        <rect x="140" y="72" width="50" height="62" rx="4" fill="#c4d3e4" />
        <circle cx="165" cy="94" r="12" fill="#9fb2c8" /><rect x="149" y="110" width="32" height="20" rx="8" fill="#9fb2c8" />
        <rect x="30" y="76" width="95" height="6" rx="3" fill="#7d8fa6" />
        <rect x="30" y="92" width="80" height="6" rx="3" fill="#a3b2c4" />
        <rect x="30" y="106" width="88" height="6" rx="3" fill="#a3b2c4" />
        <rect x="30" y="126" width="70" height="6" rx="3" fill="#a3b2c4" />
        <text x="30" y="150" fontSize="8" fill="#55657a">บัตรตัวจริง เห็นครบทั้งใบ</text>
      </g>
      <g transform="rotate(3 270 140)">
        <rect x="196" y="58" width="150" height="170" fill="#fffdf6" stroke="#d8d0bf" />
        <g fontFamily="'Itim','Mali','Comic Sans MS',cursive" fill="#1d3fa0" fontSize="12.5">
          <text x="206" y="88">ใช้สำหรับฝากขาย</text>
          <text x="206" y="108">เหรียญกับ BOSS STORE</text>
          <text x="206" y="128">เท่านั้น</text>
          <text x="206" y="160">ลงชื่อ สมชาย ใจดี</text>
          <text x="206" y="186">ลงวันที่ 2 ม.ค. 2570</text>
        </g>
        <path d="M262 198 q10 -14 22 0 t22 -2" stroke="#1d3fa0" fill="none" strokeWidth="1.6" />
      </g>
      <rect x="8" y="8" width="150" height="20" rx="10" fill="rgba(0,0,0,.55)" />
      <text x="18" y="22" fontSize="10.5" fill="#fff" fontWeight="700">✓ ตัวอย่างรูปที่ถูกต้อง</text>
    </svg>
  );
}

// 28 พ.ย.: สถานะคำขอฝากขาย (จำในเครื่อง · รหัสลับใช้ดูสลิปได้เฉพาะเครื่องนี้)
const SELL_REQS_KEY = 'bossstore_sell_reqs';
function loadSellReqs() {
  try {
    const a = JSON.parse(localStorage.getItem(SELL_REQS_KEY) || '[]');
    return Array.isArray(a) ? a.filter((r) => r && r.code && r.token && Date.now() - (r.at || 0) < 30 * 86400000) : [];
  } catch { return []; }
}
function saveSellReq(r) {
  try { localStorage.setItem(SELL_REQS_KEY, JSON.stringify([r, ...loadSellReqs().filter((x) => x.code !== r.code)].slice(0, 10))); } catch { /* ข้ามได้ */ }
}

function NightCutoffBanner({ start = '03:00', end = '09:00', style = {} }) {
  return (
    <div role="alert" style={{
      marginTop: 12, padding: '12px 14px', borderRadius: 14,
      border: '2px solid #f59e0b',
      background: 'linear-gradient(135deg, rgba(245,158,11,.20), rgba(234,88,12,.14))',
      color: 'var(--ink)', lineHeight: 1.5, ...style,
    }}>
      <div style={{ font: '800 14.5px/1.35 Prompt,sans-serif', color: '#f59e0b' }}>
        🌙 ช่วงเวลานอกรอบโอน ({start} – {end} น.)
      </div>
      <div style={{ marginTop: 4, fontSize: 13.5 }}>
        สามารถโอนเหรียญส่งคำขอฝากขายไว้ได้ตามปกติ ร้านจะเริ่มโอนเงินให้ตามคิวตั้งแต่เวลา <b>{end} น.</b> เป็นต้นไป
      </div>
    </div>
  );
}

function SellStatus({ req, compact = false, hideDone = false, payTo = '', estThb = null, onStatus = null }) {
  const [st, setSt] = useState(null);
  useEffect(() => { if (onStatus && st) onStatus(st); }, [st, onStatus]);
  const [showImg, setShowImg] = useState(!compact);  // 1 ธ.ค.: ในประวัติ ซ่อนรูปสลิปไว้ก่อน กดดูเอง
  // 1 ธ.ค. ร้านสั่ง: รอเกิน 5 นาทียังไม่ได้เงิน → ให้ทักเพจ (ปุ่ม LINE / Messenger เหมือนหน้าซื้อ)
  const [t0] = useState(() => req.at || Date.now());
  const [pressedAt, setPressedAt] = useState(0);  // 3 ธ.ค.: นับ 5 นาทีใหม่ตอนลูกค้ากด "โอนเหรียญเรียบร้อย"
  const [, setNow] = useState(0);
  // 2 ธ.ค. ร้านสั่ง: นับถอยหลัง 5 นาที (เดินทุกวินาที) ครบแล้วโชว์ปุ่มทักเพจ/LINE
  useEffect(() => { const t = setInterval(() => setNow((n) => n + 1), 1000); return () => clearInterval(t); }, []);
  const nowMs = Date.now();
  const left = Math.max(0, Math.ceil(((pressedAt || t0) + 5 * 60 * 1000 - nowMs) / 1000));
  const late = left === 0;
  const mmss = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
  // 8 ธ.ค. ร้านสั่ง: คำขอช่วงตัดรอบดึก (03:00–09:00) → นับถอยหลังไปรอบโอนเช้า 09:00 น. และซ่อนปุ่มทักแชทจนเลยรอบโอน 10 นาที
  const resumeIso = st?.payout_resume_at || req.payoutResumeAt || null;
  const nightStart = st?.night_start || req.nightStart || '03:00';
  const nightEnd = st?.night_end || req.nightEnd || '09:00';
  const resumeMs = resumeIso ? Date.parse(resumeIso) : NaN;
  const hasNightResume = Number.isFinite(resumeMs);
  const nightLeftSec = hasNightResume ? Math.max(0, Math.ceil((resumeMs - nowMs) / 1000)) : 0;
  const nightHh = Math.floor(nightLeftSec / 3600);
  const nightMm = Math.floor((nightLeftSec % 3600) / 60);
  const nightSs = nightLeftSec % 60;
  const nightHhmmss = `${String(nightHh).padStart(2, '0')}:${String(nightMm).padStart(2, '0')}:${String(nightSs).padStart(2, '0')}`;
  const nightLate = hasNightResume && nowMs >= resumeMs + 10 * 60 * 1000;
  useEffect(() => {
    let alive = true, timer;
    const tick = async () => {
      try {
        const d = await (await fetch('/api/sell', { method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'status', code: req.code, token: req.token }) })).json();
        if (!alive) return;
        setSt(d);
        if (['paid', 'rejected', 'unknown', 'cancelled'].includes(d.status)) return; // จบแล้ว ไม่ถามต่อ
        if (d.status === 'expired' && alive) { timer = setTimeout(tick, 60000); return; }  // หมดอายุ: ร้านยังจ่ายได้ เช็กห่างๆ
      } catch { /* ลองใหม่รอบหน้า */ }
      if (alive) timer = setTimeout(tick, document.hidden ? 60000 : 5000);  // 1 ธ.ค. ร้านสั่ง: สลิปขึ้นเร็วขึ้น (เดิม 15 วิ)
    };
    tick();
    const onVis = () => { if (!document.hidden) { clearTimeout(timer); tick(); } };
    document.addEventListener('visibilitychange', onVis);
    return () => { alive = false; clearTimeout(timer); document.removeEventListener('visibilitychange', onVis); };
  }, [req.code, req.token]);
  const [slipPreview, setSlipPreview] = useState(null);
  const head = <b>#{req.code} · {req.game === 'siam' ? 'Siam' : 'Royal'} {fmtM(req.coins || 0)}</b>;
  // 3 ธ.ค. ร้านสั่ง: ยอด + บัญชีรับเงิน อยู่ในกล่องเดียวกับนาฬิกา (ไม่ต้องมีกล่องเขียวซ้ำ)
  const effectivePayTo = payTo || req.payTo || st?.bank_hint || '';
  const amt = estThb ?? req.estThb ?? st?.est_thb;
  const payLine = (amt || effectivePayTo) ? (
    <div style={{ marginTop: 8, padding: '8px 10px', borderRadius: 10, background: 'rgba(0,0,0,.18)', display: 'grid', gap: 3, fontSize: 13 }}>
      {amt ? <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}><span style={{ opacity: .82 }}>เงินทดรองที่จะได้รับ</span><b style={{ color: 'var(--good)' }}>{fmtBaht(amt)} บาท</b></div> : null}
      {effectivePayTo ? <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}><span style={{ opacity: .82 }}>เข้าบัญชี</span><b>{effectivePayTo}</b></div> : null}
    </div>
  ) : null;
  // 2 ธ.ค. ร้านสั่ง: ลูกค้ายกเลิกคำขอเองได้ (พิมพ์จำนวนผิด ยังไม่โอน) — เฉพาะที่ยังรอ · บอทแจ้งร้านให้
  const [askCancel, setAskCancel] = useState(false);
  const [cancelErr, setCancelErr] = useState('');
  const cancelReq = async () => {
    setCancelErr('');
    try {
      const d = await (await fetch('/api/sell', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'cancel', code: req.code, token: req.token }) })).json();
      if (d.status === 'cancelled') setSt({ status: 'cancelled' });
      else { setCancelErr(d.message || 'ยกเลิกไม่ได้ กรุณาทักแชทร้าน'); setAskCancel(false); }
    } catch { setCancelErr('เชื่อมต่อร้านไม่ได้ ลองใหม่'); }
  };
  const [idCopied, setIdCopied] = useState(false);
  const [askConfirm, setAskConfirm] = useState(false);
  const [sending, setSending] = useState(false);
  const [sendErr, setSendErr] = useState('');
  const markTransferred = async () => {
    setSendErr(''); setSending(true);
    try {
      const d = await (await fetch('/api/sell', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'transferred', code: req.code, token: req.token }) })).json();
      if (d.transferred) {
        setAskConfirm(false); setPressedAt(Date.now());
        setSt((s) => ({ ...s, status: d.status || 'pending', transferred: true,
          ...(d.payout_resume_at ? { payout_resume_at: d.payout_resume_at } : {}),
          ...(d.night_start ? { night_start: d.night_start } : {}),
          ...(d.night_end ? { night_end: d.night_end } : {}) }));
      }
      else setSendErr(d.message || 'แจ้งร้านไม่ได้ กรุณาลองใหม่ หรือทักแชทร้าน');
    } catch { setSendErr('เชื่อมต่อร้านไม่ได้ ลองใหม่'); }
    setSending(false);
  };
  if (!st) {
    return (<div className="bs-alert info" style={{ marginTop: 10 }}>{head}<br />กำลังโหลดสถานะ…</div>);
  }
  // 5 ธ.ค. ร้านสั่ง: เหรียญที่โอนมาไม่ตรงคำขอ → บอทยกเลิกให้ · บอกลูกค้าทำรายการใหม่ตามจำนวนที่โอนจริง
  if (st.status === 'cancelled' && st.mismatch) {
    return (
      <div className="bs-alert bad" style={{ marginTop: 10 }}>{head}<br />
        <b>❗ จำนวนเหรียญที่โอนมาไม่ตรงกับคำขอ · คำขอนี้ถูกยกเลิก</b><br />
        ร้านพบเหรียญ {st.mismatch.found ? <b>{fmtM(st.mismatch.found)}</b> : '-'} แต่คำขอคือ <b>{fmtM(st.mismatch.asked || st.coins || 0)}</b><br />
        👉 กรุณาทำรายการใหม่ด้านล่าง ใส่จำนวน {st.mismatch.found ? <b>{fmtM(st.mismatch.found)}</b> : 'ให้ตรงกับที่โอน'} แล้วกดยืนยัน
        แล้วกด "ส่งเหรียญเรียบร้อยแล้ว" ได้เลย <b>ไม่ต้องโอนเหรียญซ้ำ</b>
      </div>);
  }
  // 3 ธ.ค.: กล่อง "คำขอล่าสุด" บนสุด ไม่โชว์รายการที่ยกเลิก/ไม่พบ (ดูได้ในประวัติ)
  if (hideDone && ['cancelled', 'unknown'].includes(st.status)) return null;
  // 3 ธ.ค. ร้านสั่ง: ส่งคำขอแล้วยังไม่แจ้งร้าน → ลูกค้าโอนเหรียญในเกม แล้วกด "✅ โอนเหรียญเรียบร้อยแล้ว" ร้านถึงได้การ์ด
  if (st.status === 'pending' && st.transferred === false) {
    const coinsText = fmtM(req.coins || st.coins || 0);
    return (
      <div className="bs-alert warn" style={{ marginTop: 10 }}>{head}<br />
        {/* 4 ธ.ค. ร้านสั่ง (#JA6BTZ กดยืนยันก่อนโอนจริง): บอทเช็ก 5 นาทีไม่เจอเหรียญ → กลับมาหน้านี้ + บอกลูกค้า */}
        {st.not_found && (
          <div style={{ margin: '6px 0 10px', padding: '10px 12px', borderRadius: 10, border: '2px solid var(--bad)', background: 'var(--bad-bg)',
            color: 'var(--ink)', font: '700 15px/1.45 Prompt,sans-serif' }}>
            ❗ ร้านยังไม่พบเหรียญเข้าไอดีร้าน · โอนเหรียญในเกมให้เสร็จก่อน แล้วกดยืนยันอีกครั้ง
          </div>)}
        {payLine}
        {hasNightResume && (
          <div style={{ marginTop: 10, padding: '7px 10px', borderRadius: 10, border: '1.5px solid #f59e0b',
            background: 'rgba(245,158,11,.18)', color: '#f59e0b', font: '700 13px/1.4 Prompt,sans-serif' }}>
            🌙 นอกรอบโอน · รายการนี้จะได้รับเงินรอบเช้า {nightEnd} น.
          </div>
        )}
        <div style={{ marginTop: 10, font: '700 13.5px/1.4 Prompt,sans-serif', color: 'var(--ink)' }}>
          1. คัดลอกไอดีร้าน แล้วเข้าเกมโอน <b style={{ color: 'var(--gold)' }}>{coinsText}</b>
        </div>
        {st.receive_id && (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginTop: 6, padding: '10px 12px',
            borderRadius: 10, background: 'rgba(0,0,0,.25)' }}>
            <div><small style={{ color: 'var(--muted)' }}>ไอดี {req.game === 'siam' ? 'Siam' : 'Royal'} ของร้าน</small>
              <div style={{ font: '800 26px/1.1 Prompt,sans-serif', letterSpacing: 1, color: 'var(--ink)' }}>{st.receive_id}</div></div>
            <button type="button" className="bs-btn primary" style={{ width: 'auto', padding: '8px 12px', fontSize: 14, margin: 0 }}
              onClick={async () => { await copyToClipboard(st.receive_id); setIdCopied(true); setTimeout(() => setIdCopied(false), 2000); }}>
              {idCopied ? 'คัดลอกแล้ว ✓' : '📋 คัดลอก ID'}</button>
          </div>)}
        <div style={{ marginTop: 12, font: '700 13.5px/1.4 Prompt,sans-serif', color: 'var(--ink)' }}>
          2. โอนในเกมเสร็จแล้ว กลับมากดยืนยันด้านล่าง
        </div>
        {/* 5 ธ.ค. ร้านสั่ง: ปรับข้อความไม่ให้ตัดคำขาด + ปุ่มเขียวเข้มคมชัด + ถามยืนยัน 1 ครั้งกันมือลั่นก่อนโอน */}
        <div style={{ marginTop: 6, padding: '9px 12px', borderRadius: 10, border: '1.5px solid var(--bad)', background: 'var(--bad-bg)',
          color: 'var(--ink)', font: '700 13.5px/1.45 Prompt,sans-serif' }}>
          ⚠️ โอนเหรียญในเกมให้เสร็จก่อน แล้ว<span style={{ color: 'var(--bad)' }}>กลับมากดปุ่มสีเขียว</span> ร้านถึงจะเริ่มตรวจและโอนเงินให้
        </div>
        {!askConfirm ? (
          <button type="button" className="bs-btn" disabled={sending} onClick={() => { setAskCancel(false); setAskConfirm(true); }}
            style={{ marginTop: 10, background: 'linear-gradient(135deg, #10b981, #059669)', color: '#fff', fontSize: 'clamp(13px, 3.9vw, 17px)', whiteSpace: 'nowrap', paddingLeft: 10, paddingRight: 10, boxShadow: 'inset 0 1px 0 rgba(255,255,255,.22), 0 8px 22px rgba(16,185,129,.35)' }}>
            ✅ ส่งเหรียญเรียบร้อยแล้ว กดยืนยัน</button>
        ) : (
          <div style={{ marginTop: 10, padding: '12px', borderRadius: 12, border: '2px solid #10b981', background: 'var(--card)' }}>
            <div style={{ font: '700 14px/1.45 Prompt,sans-serif', color: 'var(--ink)' }}>
              ยืนยันว่าเข้าเกมโอน <b style={{ color: 'var(--gold)' }}>{coinsText}</b> เข้าไอดี <b>{st.receive_id || 'ร้าน'}</b> เรียบร้อยแล้ว?
            </div>
            {hasNightResume && (
              <div style={{ marginTop: 6, padding: '6px 10px', borderRadius: 8, background: 'rgba(245,158,11,.18)', border: '1px solid #f59e0b',
                color: '#f59e0b', font: '700 13px/1.4 Prompt,sans-serif' }}>
                🌙 รายการนี้จะได้รับเงินรอบเช้า {nightEnd} น.
              </div>
            )}
            <small style={{ display: 'block', marginTop: 4, color: 'var(--muted)' }}>ถ้ายังไม่ได้โอนในเกม ให้กด "ยังไม่ได้โอน" แล้วไปโอนก่อนนะครับ</small>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.3fr', gap: 8, marginTop: 10 }}>
              <button type="button" className="bs-btn ghost" disabled={sending} style={{ padding: '10px 8px', fontSize: 14 }} onClick={() => setAskConfirm(false)}>ยังไม่ได้โอน</button>
              <button type="button" className="bs-btn" disabled={sending} style={{ padding: '10px 8px', fontSize: 14, background: 'linear-gradient(135deg, #10b981, #059669)', color: '#fff', boxShadow: 'inset 0 1px 0 rgba(255,255,255,.22), 0 6px 16px rgba(16,185,129,.32)' }} onClick={markTransferred}>
                {sending ? 'กำลังแจ้งร้าน...' : '✅ โอนแล้ว ยืนยัน'}</button>
            </div>
          </div>
        )}
        {sendErr && <small style={{ display: 'block', marginTop: 6, color: 'var(--bad)' }}>{sendErr}</small>}
        {!askCancel ? (
          <button type="button" onClick={() => { setAskConfirm(false); setAskCancel(true); }}
            style={{ display: 'block', margin: '10px 0 0 auto', background: 'none', border: 0, color: 'var(--muted)', fontSize: 13, textDecoration: 'underline', cursor: 'pointer' }}>
            ยกเลิกคำขอนี้</button>
        ) : (
          <div style={{ marginTop: 10, padding: 10, borderRadius: 10, border: '1px solid var(--line)', background: 'var(--card)' }}>
            <small>ยกเลิกคำขอ #{req.code} ใช่ไหม? <b>ถ้าโอนเหรียญเข้าร้านไปแล้ว อย่ายกเลิก</b> ให้กด ✅ ส่งเหรียญเรียบร้อยแล้ว กดยืนยัน แทน</small>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 8 }}>
              <button type="button" className="bs-btn ghost" style={{ padding: '8px 10px', fontSize: 14 }} onClick={() => setAskCancel(false)}>ไม่ยกเลิก</button>
              <button type="button" className="bs-btn" style={{ padding: '8px 10px', fontSize: 14, background: 'var(--bad)', color: '#fff' }} onClick={cancelReq}>ยืนยันยกเลิก</button>
            </div>
          </div>)}
        {cancelErr && <small style={{ display: 'block', marginTop: 6, color: 'var(--bad)' }}>{cancelErr}</small>}
      </div>);
  }
  if (st.status === 'pending') {
    return (
      <div className="bs-alert warn" style={{ marginTop: 10 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span>{hasNightResume ? <>🌙 <b>รอโอนเงินรอบเช้า {nightEnd} น.</b></> : <>⏳ <b>กำลังตรวจเหรียญและโอนเงิน</b></>}</span>
          <span style={{ fontSize: 12.5, opacity: .85 }}>{head}</span>
        </div>
        {payLine}
        {hasNightResume ? (
          <>
            {!nightLate ? (
              <div style={{ marginTop: 10, textAlign: 'center', paddingTop: 8, borderTop: '1px dashed color-mix(in srgb,var(--warn) 35%,transparent)' }}>
                {nightLeftSec > 0 ? (
                  <>
                    <div style={{ fontSize: 13.5, fontWeight: 700, color: '#f59e0b' }}>
                      🌙 รอโอนเงินรอบเช้า {nightEnd} น. (อีก {nightHhmmss})
                    </div>
                    <div style={{ font: '800 28px/1.15 Prompt,sans-serif', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap', marginTop: 4 }} aria-live="off">
                      ⏱️ {nightHhmmss}
                    </div>
                    <small style={{ display: 'block', marginTop: 6, opacity: .88 }}>
                      ร้านจะเริ่มโอนเงินให้ตามคิวตั้งแต่เวลา {nightEnd} น. · หน้านี้จะอัปเดตและโชว์สลิปให้อัตโนมัติ
                    </small>
                  </>
                ) : (
                  <>
                    <div style={{ fontSize: 14, fontWeight: 700, color: '#f59e0b' }}>
                      ☀️ ถึงรอบโอนเงินเช้า {nightEnd} น. แล้ว · ร้านกำลังทยอยโอนตามคิว
                    </div>
                    <small style={{ display: 'block', marginTop: 6, opacity: .88 }}>
                      หน้านี้จะอัปเดตและโชว์สลิปให้อัตโนมัติ
                    </small>
                  </>
                )}
              </div>
            ) : (
              <>
                <div style={{ marginTop: 10 }}><b>เลยเวลารอบโอนเช้า {nightEnd} น. เกิน 10 นาทีแล้ว? ทักแชทร้านพร้อมรหัส #{req.code}</b></div>
                <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                  <a className="bs-btn" style={{ flex: 1, background: '#06C755', color: '#fff' }} href={LINE_OA_URL} target="_blank" rel="noopener noreferrer">LINE</a>
                  <a className="bs-btn" style={{ flex: 1, background: '#0084FF', color: '#fff' }} href={MESSENGER_URL} target="_blank" rel="noopener noreferrer">
                    Messenger<span className="bs-badge" style={{ marginLeft: 6, background: '#fff', whiteSpace: 'nowrap', flex: 'none', padding: '4px 7px' }}>เร็วสุด</span>
                  </a>
                </div>
              </>
            )}
          </>
        ) : (
          <>
            {!late && (
              <div style={{ marginTop: 10, textAlign: 'center', paddingTop: 8, borderTop: '1px dashed color-mix(in srgb,var(--warn) 35%,transparent)' }}>
                <div style={{ fontSize: 12.5, opacity: .85 }}>ทำรายการภายใน</div>
                <div style={{ font: '800 28px/1.15 Prompt,sans-serif', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap', marginTop: 2 }} aria-live="off">⏱️ {mmss} นาที</div>
                <small style={{ display: 'block', marginTop: 4, opacity: .85 }}>หน้านี้จะอัปเดตและโชว์สลิปให้อัตโนมัติ</small>
                <small style={{ display: 'block', marginTop: 6 }}>หากเกินเวลา ทักแชทร้านพร้อมรหัส <b>#{req.code}</b> ได้เลย</small>
                <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                  <a className="bs-btn" style={{ flex: 1, background: '#06C755', color: '#fff', padding: '8px 10px', fontSize: 13.5 }} href={LINE_OA_URL} target="_blank" rel="noopener noreferrer">ทัก LINE</a>
                  <a className="bs-btn" style={{ flex: 1, background: '#0084FF', color: '#fff', padding: '8px 10px', fontSize: 13.5 }} href={MESSENGER_URL} target="_blank" rel="noopener noreferrer">ทัก Messenger</a>
                </div>
              </div>
            )}
            {late && (<>
              <div style={{ marginTop: 10 }}><b>รอเกิน 5 นาทีแล้ว? ทักแชทร้านพร้อมรหัส #{req.code}</b></div>
              <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                <a className="bs-btn" style={{ flex: 1, background: '#06C755', color: '#fff' }} href={LINE_OA_URL} target="_blank" rel="noopener noreferrer">LINE</a>
                <a className="bs-btn" style={{ flex: 1, background: '#0084FF', color: '#fff' }} href={MESSENGER_URL} target="_blank" rel="noopener noreferrer">
                  Messenger<span className="bs-badge" style={{ marginLeft: 6, background: '#fff', whiteSpace: 'nowrap', flex: 'none', padding: '4px 7px' }}>เร็วสุด</span>
                </a>
              </div>
            </>)}
          </>
        )}
        {/* 3 ธ.ค. ร้านสั่ง: ลูกค้ากดส่งเหรียญเรียบร้อยแล้ว = เหรียญอยู่ที่ร้าน → ไม่มีปุ่มยกเลิก (กันมือลั่น) */}
        {st.transferred === true ? null : !askCancel ? (
          <button type="button" onClick={() => setAskCancel(true)}
            style={{ display: 'block', margin: '14px auto 0', background: 'none', border: 0, color: 'var(--muted)', fontSize: 12.5, textDecoration: 'underline', cursor: 'pointer' }}>
            ยังไม่ได้โอนเหรียญ? ยกเลิกคำขอนี้</button>
        ) : (
          <div style={{ marginTop: 10, padding: 10, borderRadius: 10, border: '1px solid var(--line)', background: 'var(--card)' }}>
            <small>⚠️ <b>หากคุณโอนเหรียญในเกมให้ร้านแล้ว ห้ามกดยกเลิกคำขอนี้</b> — กดยืนยันเฉพาะกรณียังไม่ได้โอนเหรียญเท่านั้น (คำขอ #{req.code})</small>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 8 }}>
              <button type="button" className="bs-btn ghost" style={{ padding: '8px 10px', fontSize: 14 }} onClick={() => setAskCancel(false)}>ไม่ยกเลิก</button>
              <button type="button" className="bs-btn" style={{ padding: '8px 10px', fontSize: 14, background: 'var(--bad)', color: '#fff' }} onClick={cancelReq}>ยืนยันยกเลิก</button>
            </div>
          </div>)}
        {cancelErr && <small style={{ display: 'block', marginTop: 6, color: 'var(--bad)' }}>{cancelErr}</small>}
      </div>);
  }
  if (st.status === 'expired') {  // 2 ธ.ค. ร้านสั่ง: ค้างเกิน 24 ชม. หมดอายุ
    return (
      <div className="bs-alert info" style={{ marginTop: 10 }}>{head}<br />⌛ คำขอหมดอายุ (เกิน 24 ชม.)
        <div style={{ marginTop: 6 }}><small>ถ้าโอนเหรียญเข้าร้านไปแล้ว ทักแชทร้านพร้อมรหัส #{req.code} · ถ้ายังไม่โอน ส่งคำขอใหม่ได้เลย</small></div>
        <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
          <a className="bs-btn" style={{ flex: 1, background: '#06C755', color: '#fff', padding: '8px 10px' }} href={LINE_OA_URL} target="_blank" rel="noopener noreferrer">LINE</a>
          <a className="bs-btn" style={{ flex: 1, background: '#0084FF', color: '#fff', padding: '8px 10px' }} href={MESSENGER_URL} target="_blank" rel="noopener noreferrer">Messenger</a>
        </div>
      </div>);
  }
  if (st.status === 'cancelled') {
    return (<div className="bs-alert info" style={{ marginTop: 10, opacity: 0.85 }}>{head}<br />🚫 ยกเลิกคำขอแล้ว · ส่งคำขอใหม่ได้ด้านล่าง</div>);
  }
  if (st.status === 'rejected') {
    return (<div className="bs-alert bad" style={{ marginTop: 10 }}>{head}<br />❌ ไม่ผ่านการตรวจ กรุณาทักแชทเพจ BOSS STORE</div>);
  }
  if (st.status === 'paid') {
    const paidAmt = st.amount != null ? `${Number(st.amount).toLocaleString(undefined, { minimumFractionDigits: 2 })} บาท` : '';
    return (
      <>
        <SlipPreview src={slipPreview} onClose={() => setSlipPreview(null)} />
        <div className="bs-alert good" style={{ marginTop: 10 }}>
          {!compact ? (
            <div style={{ textAlign: 'center', marginBottom: 8 }}>
              <div style={{ fontSize: 26, lineHeight: 1.1 }} aria-hidden="true">🎉</div>
              <b style={{ display: 'block', font: '800 18px/1.3 Prompt,sans-serif', marginTop: 4 }}>โอนเงินเรียบร้อยแล้ว!</b>
              {paidAmt && <div style={{ font: '800 24px/1.2 Prompt,sans-serif', color: 'var(--ink)', marginTop: 2 }}>{paidAmt}</div>}
              <div style={{ fontSize: 12.5, marginTop: 4, opacity: .9 }}>
                {effectivePayTo ? <>เข้าบัญชี <b>{effectivePayTo}</b> · </> : null}
                {req.game === 'siam' ? 'Siam' : 'Royal'} {fmtM(req.coins || 0)} (#{req.code})
              </div>
              {st.paid_at && <small style={{ display: 'block', marginTop: 2, opacity: .8 }}>{st.paid_at}{st.ref ? ` · อ้างอิง ${st.ref}` : ''}</small>}
            </div>
          ) : (<>
            {head}<br />
            <b>✅ โอนเงินแล้ว{paidAmt ? ` ${paidAmt}` : ''}</b>
            {st.paid_at ? <> · {st.paid_at}</> : null}
            {effectivePayTo ? <><br /><small>เข้าบัญชี {effectivePayTo}</small></> : null}
            {st.ref ? <><br /><small>เลขอ้างอิง {st.ref}</small></> : null}
          </>)}
          {compact && st.slip && (
            <button type="button" className="bs-btn ghost" style={{ marginTop: 8, padding: '8px 12px', fontSize: 14 }} onClick={() => setShowImg((v) => !v)}>
              {showImg ? 'ซ่อนสลิป ▲' : '🧾 ดูสลิปโอนเงิน ▼'}</button>)}
          {/* 5 ธ.ค. ร้านสั่ง: ไม่ต้องโชว์รูปจอ "ร้านรับเหรียญในเกมแล้ว" ให้ลูกค้า (เหลือสลิปอย่างเดียว) */}
          {showImg && st.slip && (<>
            <small style={{ display: 'block', marginTop: 8 }}>💸 สลิปโอนเงิน</small>
            <img src={st.slip} alt={`สลิปโอนเงิน #${req.code}`} style={{ display: 'block', width: '100%', marginTop: 4, borderRadius: 10 }} />
            <button type="button" className="bs-btn" style={{ marginTop: 10, padding: '10px 12px', fontSize: 14, background: 'var(--good)', color: '#fff' }}
              onClick={() => saveSlipImage(st.slip, `BOSS-STORE-SLIP-${req.code}.jpg`, setSlipPreview)}>
              💾 บันทึกรูปสลิป</button>
          </>)}
        </div>
      </>
    );
  }
  return null;
}

// 5 ธ.ค. ร้านสั่ง: ป้ายปิดรับฝากขาย + แสดงเวลาเปิดรอบถัดไป + นาฬิกานับถอยหลัง (ถึงเวลาเปิดเองอัตโนมัติ)
function SellClosedBox({ info, onReopen }) {
  const reopenMs = info?.reopen_at ? Number(info.reopen_at) * 1000 : 0;
  const [now, setNow] = useState(() => Date.now());
  const firedRef = useRef(false);
  useEffect(() => {
    firedRef.current = false;
    if (!reopenMs) return undefined;
    const t = setInterval(() => {
      const cur = Date.now();
      setNow(cur);
      if (cur >= reopenMs && !firedRef.current) {
        firedRef.current = true;
        onReopen && onReopen();
      }
    }, 1000);
    return () => clearInterval(t);
  }, [reopenMs, onReopen]);

  const leftSec = reopenMs ? Math.max(0, Math.ceil((reopenMs - now) / 1000)) : 0;
  const hh = Math.floor(leftSec / 3600);
  const mm = Math.floor((leftSec % 3600) / 60);
  const ss = leftSec % 60;
  const countdown = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
  const reopenDate = reopenMs ? new Date(reopenMs) : null;
  const reopenHHMM = reopenDate
    ? `${String(reopenDate.getHours()).padStart(2, '0')}:${String(reopenDate.getMinutes()).padStart(2, '0')}`
    : '';
  const hasHours = !!(info?.hours?.on && info.hours.start && info.hours.end);

  return (
    <div className="bs-alert warn" style={{ marginTop: 14, textAlign: 'center' }}>
      <div style={{ fontSize: 24, lineHeight: 1.1 }} aria-hidden="true">⏸️</div>
      <b style={{ display: 'block', font: '700 16px/1.35 Prompt,sans-serif', marginTop: 4 }}>
        {info?.close_reason === 'pause' ? 'ร้านปิดพักรับฝากขายชั่วคราว' : 'ขณะนี้ปิดรับฝากขายผ่านเว็บชั่วคราว'}
      </b>
      {hasHours && (
        <div style={{ fontSize: 13.5, marginTop: 6, color: 'var(--ink)' }}>
          เปิดรับฝากขายเวลา <b>{info.hours.start} – {info.hours.end} น.</b>
        </div>
      )}
      {reopenMs > 0 && leftSec > 0 && (
        <div style={{ marginTop: 10, padding: '10px 12px', borderRadius: 12, background: 'rgba(0,0,0,.2)', border: '1px dashed color-mix(in srgb,var(--warn) 45%,transparent)' }}>
          <div style={{ fontSize: 12.5, opacity: .88 }}>
            เปิดรับอีกครั้งเวลา <b style={{ color: 'var(--ink)' }}>{reopenHHMM} น.</b>
          </div>
          <div style={{ font: '800 26px/1.2 Prompt,sans-serif', color: 'var(--ink)', fontVariantNumeric: 'tabular-nums', marginTop: 2 }} aria-live="off">
            ⏱️ {countdown}
          </div>
          <small style={{ display: 'block', marginTop: 3, opacity: .82 }}>ถึงเวลาแล้วหน้านี้จะเปิดให้ฝากขายเองอัตโนมัติ</small>
        </div>
      )}
      <div style={{ fontSize: 13, marginTop: 10 }}>
        {reopenMs > 0 ? 'หากมีเรื่องด่วน สามารถทักแชทเพจไว้ได้ครับ' : 'ลูกค้าสามารถทักแชทเพจเพื่อสอบถามเวลาเปิดรับ หรือฝากขายกับแอดมินได้โดยตรง'}
      </div>
      <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
        <a className="bs-btn" style={{ flex: 1, background: '#06C755', color: '#fff', padding: '10px 12px', fontSize: 14 }} href={LINE_OA_URL} target="_blank" rel="noopener noreferrer">ทัก LINE</a>
        <a className="bs-btn" style={{ flex: 1, background: '#0084FF', color: '#fff', padding: '10px 12px', fontSize: 14 }} href={MESSENGER_URL} target="_blank" rel="noopener noreferrer">
          Messenger<span className="bs-badge" style={{ marginLeft: 6, background: '#fff', whiteSpace: 'nowrap', flex: 'none', padding: '3px 6px' }}>เร็วสุด</span>
        </a>
      </div>
    </div>
  );
}

export function SellPage() {
  const [theme, setTheme] = useState(() => { try { return localStorage.getItem('bossstore_theme2') === 'light' ? 'light' : 'dark'; } catch { return 'dark'; } });
  useEffect(() => {
    document.documentElement.classList.toggle('theme-dark', theme === 'dark');
    try { localStorage.setItem('bossstore_theme2', theme); } catch { /* ข้ามได้ */ }
  }, [theme]);
  const [game, setGame] = useState('royal');
  // 1 ธ.ค. ร้านสั่ง: ไอดีที่เคยใช้ขึ้นเป็นปุ่มเหมือนหน้าซื้อ (ใช้ประวัติเดียวกับหน้าเติมเหรียญ)
  const [recentIds, setRecentIds] = useState(loadRecent);
  const [gameId, setGameId] = useState(() => (loadRecent().royal || [])[0] || '');
  const forgetSellId = (g, id) => setRecentIds((prev) => {
    const next = { ...prev, [g]: (prev[g] || []).filter((x) => x !== id) }; saveRecent(next); return next;
  });
  const rememberSellId = (g, id) => setRecentIds((prev) => {
    const next = { ...prev, [g]: [id, ...(prev[g] || []).filter((x) => x !== id)].slice(0, RECENT_MAX) }; saveRecent(next); return next;
  });
  const [coins, setCoins] = useState(0);
  const [custom, setCustom] = useState('');
  const [info, setInfo] = useState(null);
  const [checking, setChecking] = useState(false);
  const [kyc, setKyc] = useState({ name: '', phone: '', nid: '', bank: '', account: '', image: '', extra: [], adult: false, consent: false, accept: false });
  const [reviewing, setReviewing] = useState(false);
  const [showExample, setShowExample] = useState(false);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [done, setDone] = useState(null);
  const [doneSt, setDoneSt] = useState(null);
  const [activeWaitMap, setActiveWaitMap] = useState({});
  const [showNewForm, setShowNewForm] = useState(false);
  useEffect(() => { setDoneSt(null); }, [done?.code]);
  const hasActiveTransfer = Object.values(activeWaitMap).some(Boolean);
  const recentReqs = useMemo(() => loadSellReqs(), [done]);
  // 3 ธ.ค.: แยกคำขอ 24 ชม. (ยังไม่หมดอายุ) ออกจากประวัติเก่า
  const activeReqs = recentReqs.filter((r) => Date.now() - (r.at || 0) < 24 * 3600 * 1000);
  const oldReqs = recentReqs.filter((r) => Date.now() - (r.at || 0) >= 24 * 3600 * 1000);
  // 3 ธ.ค.: แยกคำขอ 24 ชม. (ยังไม่หมดอายุ) ออกจากประวัติเก่า · ประวัติเก่าพับไว้ก่อน (คำขอล่าสุดโชว์บนสุดอยู่แล้ว)
  const [showHist, setShowHist] = useState(false);
  const [showTerms, setShowTerms] = useState(false);
  const idInputRef = useRef(null);
  const fileRef = useRef(null);
  // 1 ธ.ค. ร้านสั่ง: ใส่จำนวนแล้วเลื่อนไปขั้นถัดไปเอง (ลงทะเบียน / ไอดีร้าน + ปุ่มส่ง)
  const nextRef = useRef(null);
  const goNext = () => setTimeout(() => nextRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 150);

  const idOk = /^\d{4,12}$/.test(gameId);
  const [recheck, setRecheck] = useState(0);
  const [verifyId, setVerifyId] = useState('');
  const [pick, setPick] = useState(null);  // 1 ธ.ค.: บัญชีที่เคยเติมที่ลูกค้าเลือกรับเงิน (เลือกได้ แก้ไม่ได้)
  const [fullAcct, setFullAcct] = useState('');
  const [needAcct, setNeedAcct] = useState(null);
  useEffect(() => { setVerifyId(''); setPick(null); setFullAcct(''); setNeedAcct(null); }, [game, gameId]);
  useEffect(() => {
    let alive = true;
    const t = setTimeout(async () => {
      setChecking(true);
      try {
        const d = await (await fetch(`/api/sell?game=${game}&id=${idOk ? gameId : ''}`)).json();
        if (alive) setInfo(d);
      } catch { if (alive) setInfo({ open: false }); }
      if (alive) setChecking(false);
    }, idOk ? 600 : 0);
    return () => { alive = false; clearTimeout(t); };
  }, [game, gameId, idOk, recheck]);
  useEffect(() => {
    setCoins(0); setCustom(''); setReviewing(false);
    // เปลี่ยนเกม → ใช้ไอดีล่าสุดของเกมนั้น (ถ้าช่องว่าง หรือเป็นไอดีจากประวัติ)
    setGameId((cur) => (!cur || Object.values(recentIds).some((l) => (l || []).includes(cur)) ? (recentIds[game] || [])[0] || '' : cur));
  }, [game]);  // eslint-disable-line react-hooks/exhaustive-deps

  const unit = game === 'siam' ? 100_000_000 : 1_000_000;
  // 8 ธ.ค. ร้านสั่ง: ทั้งผู้ขายใหม่และผู้ขายที่ลงทะเบียนแล้ว (ถ้าผูกหลายบัญชีฝั่งซื้อ) กดเลือกสลับบัญชีรับเงินได้
  const canPickAcct = !!(info?.accounts?.length && (!info.registered || info.accounts.length > 1));
  const activePick = canPickAcct ? (pick ?? info.default_pick ?? info.accounts[0]?.i) : null;
  const pickedAcc = canPickAcct ? (info.accounts || []).find((a) => a.i === activePick) : null;
  const isWallet = pickedAcc ? !!pickedAcc.wallet : !!info?.payout?.wallet;
  const payTo = pickedAcc
    ? `${pickedAcc.bank || ''} ${pickedAcc.account || ''}`.trim()
    : (info?.payout?.bank ? `${info.payout.bank} ${info.payout.account || done?.bank_hint || ''}`.trim() : (done?.bank_hint || ''));
  const estRaw = info?.rate && coins ? (coins / unit) * Number(info.rate) : null;
  // 4 ธ.ค. ร้านสั่ง: รับเข้าวอเล็ต → ปัดลงให้ลงท้ายด้วย 0 (225 → 220) · แจ้งลูกค้าก่อนกดยืนยัน
  const est = estRaw != null && isWallet ? Math.floor(Math.round(estRaw * 100) / 100 / 10) * 10 : estRaw;
  // 1 ธ.ค. ร้านสั่ง: ไอดีต้องเคยเติมกับร้านใน 30 วัน · ครั้งแรกต้องทักเพจยืนยันก่อน (ยืนยันแล้วครั้งต่อไปขายได้เลย)
  const noBuy = !!(info?.open && idOk && info.no_recent_buy);
  const mustVerify = !!(info?.open && idOk && info.first_verify && info.registered && info.pending);
  const showVerify = !!verifyId || mustVerify;
  // 1 ธ.ค. ร้านสั่ง: แอดมินกด ✅ ใน Telegram แล้วหน้าเว็บต้องเปลี่ยนเอง → ระหว่างรอยืนยัน เช็กซ้ำทุก 5 วิ
  useEffect(() => {
    if (!showVerify) return undefined;
    const t = setInterval(() => setRecheck((n) => n + 1), 5000);
    return () => clearInterval(t);
  }, [showVerify]);
  useEffect(() => {
    if (verifyId && info?.registered && !info?.pending) setVerifyId('');
  }, [verifyId, info]);
  const needKyc = !!(info?.open && idOk && !info.registered && !noBuy);
  // 1 ธ.ค. ร้านสั่ง: ปิดรูปบัตร+เลขบัตรชั่วคราว (ร้านเปิด/ปิดใน consign_config) · ชื่อบัญชีต้องตรงกับบัญชีที่เคยเติมเงิน
  const needId = info?.kyc_id !== false;
  // 1 ธ.ค. ร้านสั่ง: ไม่ให้กรอกชื่อ/เบอร์/บัญชี (ร้านมีบัญชีที่เคยเติมอยู่แล้ว) · เหลือแค่ติ๊ก 18+/ยินยอม/เงื่อนไข
  const needFields = info?.kyc_fields !== false;
  const bank = BANKS.find((b) => b.code === kyc.bank);
  const acct = kyc.account.replace(/\D/g, '');
  const phone = kyc.phone.replace(/\D/g, '');
  const extraIds = kyc.extra.map((x) => x.replace(/\D/g, '')).filter((x) => /^\d{4,12}$/.test(x));
  const kycErrors = needKyc ? [
    needFields && kyc.name.trim().split(/\s+/).length < 2 && 'ชื่อ-นามสกุล',
    needFields && !/^0\d{9}$/.test(phone) && 'เบอร์โทร 10 หลัก',
    needId && !thaiIdOk(kyc.nid) && 'เลขบัตรประชาชน',
    needFields && !kyc.bank && 'ธนาคาร',
    needFields && !(bank?.lens ? bank.lens.includes(acct.length) : (acct.length >= (bank?.len || 10) && acct.length <= 15)) && 'เลขบัญชี',
    !needFields && !(info?.accounts || []).length && 'ไม่พบบัญชีที่เคยเติม (ทักแชทร้าน)',
    // 3 ธ.ค.: บัญชีบนสุดถูกเลือกไว้ก่อนแล้ว → ไม่ต้องบังคับกดเลือก (ลบเงื่อนไข "เลือกบัญชีรับเงิน")
    needId && !kyc.image && 'รูปบัตร + ลายมือ',
    !(kyc.adult && kyc.consent && kyc.accept) && 'ติ๊กยอมรับเงื่อนไข (อายุ 18+ · PDPA · เงื่อนไขฝากขาย)',
  ].filter(Boolean) : [];
  const minOk = coins >= (info?.min_coins || unit);
  // 4 ธ.ค. ร้านสั่ง: รับเงินเข้าทรูมันนี่ วอเล็ต → ยอดปัดลงลงท้าย 0 และต้อง ≥ 100 บาท (ร้านโอนจากธนาคารเข้าวอเล็ต)
  const walletThb = info?.rate ? Math.floor(Math.round((coins / unit) * Number(info.rate) * 100) / 100 / 10) * 10 : 0;
  const walletOk = !isWallet || !(coins > 0) || walletThb >= 100;
  // 28 พ.ย. ร้านสั่ง: ค้นไอดีในเกมเหมือนฝั่งซื้อ (จอรับเหรียญ) · ไม่พบ = ห้ามไปต่อ · ค้นไม่ได้ชั่วคราว = ไปต่อได้
  const [look, setLook] = useState({ key: '', status: '', image: '' });
  useEffect(() => {
    if (!idOk || !info?.open) return undefined;
    const key = `${game}:${gameId}`;
    let alive = true;
    const t = setTimeout(async () => {
      setLook({ key, status: 'checking', image: '' });
      try {
        const d = await (await fetch(`/api/check-id?game=${game}&id=${encodeURIComponent(gameId)}&purpose=sell`)).json();
        if (alive) setLook({ key, status: d.status || 'unknown', image: d.image || '', vip: d.vip_label ?? d.vip, vipMin: d.vip_min });
      } catch { if (alive) setLook({ key, status: 'unknown', image: '' }); }
    }, 900);
    return () => { alive = false; clearTimeout(t); };
  }, [game, gameId, idOk, info?.open]);
  const lookNow = look.key === `${game}:${gameId}` ? look : { status: '', image: '' };
  const idNotFound = ['not_found', 'low_vip'].includes(lookNow.status);  // low_vip: Royal ต้อง VIP5 ขึ้นไป (28 พ.ย.)
  // 2 ธ.ค. (สเปก UX): ไอดีใช้ไม่ได้ (VIP ไม่ถึง/ไม่พบ/ไม่เคยเติม) → ซ่อนจำนวน+ลงทะเบียน · ยังไม่ลงทะเบียน (ต้องทักเพจยืนยันก่อน)
  // → ลงทะเบียนอย่างเดียว ยังไม่ถามจำนวน (บอทไม่สร้างคำขอตอนลงทะเบียนอยู่แล้ว ส่งจำนวนขั้นต่ำไปให้ผ่านการตรวจเฉยๆ)
  const blocked = noBuy || idNotFound;
  const idDone = idOk && !!info?.open && !checking && !['', 'checking'].includes(lookNow.status);
  const regOnly = needKyc && !!info?.first_verify;
  // 5 ธ.ค. ร้านสั่ง (#VWPET6): บัญชีที่ได้จากสลิปปิดบางหลัก → ลูกค้ากรอกเลขเต็มครั้งเดียว (บอทเช็กว่าตรงกับเลขที่เห็นในสลิป)
  const switchedAcct = !!(info?.registered && pickedAcc && pickedAcc.i !== info.default_pick);
  const needFull = !!(info?.open && idOk && !showVerify && (
    (switchedAcct ? !!pickedAcc?.partial : (info.registered && info.payout?.need_full))
    || (needKyc && !needFields && pickedAcc?.partial) || needAcct));
  const fullDigits = fullAcct.replace(/\D/g, '');
  const fullOk = !needFull || (fullDigits.length >= 10 && fullDigits.length <= 15);
  const fullLabel = pickedAcc ? `${pickedAcc.bank} ${pickedAcc.account}`
    : (info?.registered && info.payout ? `${info.payout.bank} ${info.payout.account}`
      : (needAcct ? `${needAcct.bank || ''} ${needAcct.hint || ''}`.trim() : ''));
  const fullBox = needFull ? (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 14, padding: '12px 14px', borderRadius: 12, border: '2px solid var(--warn)', background: 'var(--warn-bg)' }}>
      <span className="bs-label" style={{ color: 'var(--ink)' }}>🏦 กรอกเลขบัญชีรับเงินให้ครบทุกหลัก (ครั้งเดียว)</span>
      <small style={{ color: 'var(--ink)' }}>สลิปที่เคยเติมแสดงเลขไม่ครบ ({fullLabel}) · กรอกเลขบัญชีเดียวกันให้เต็ม ร้านจะโอนเข้าเลขนี้</small>
      <input className="bs-input" inputMode="numeric" maxLength={18} value={fullAcct} placeholder="เลขบัญชี 10–15 หลัก"
        onChange={(e) => setFullAcct(e.target.value.replace(/[^\d-]/g, ''))} />
      {fullDigits && !fullOk && <small style={{ color: 'var(--bad)' }}>เลขบัญชีต้องมี 10–15 หลัก</small>}
    </label>) : null;
  const ready = info?.open && idOk && (regOnly || (minOk && walletOk)) && fullOk && !kycErrors.length && !busy && !idNotFound && lookNow.status !== 'checking'
    && !noBuy && !showVerify;
  // 8 ธ.ค. ร้านสั่ง: ตัดรอบโอนเงินช่วงดึก (03:00–09:00 น.)
  const nightMode = !!(info?.open && info?.night_mode);
  const nightStart = info?.night_start || '03:00';
  const nightEnd = info?.night_end || '09:00';

  const pickImage = async (e) => {
    const f = e.target.files && e.target.files[0];
    if (!f) return;
    try { const img = await slipToDataUrl(f); setKyc((k) => ({ ...k, image: img })); } catch { setErr('อ่านรูปไม่ได้ กรุณาเลือกรูปใหม่'); }
  };
  const copyId = async () => {
    await copyToClipboard(info?.receive_id || '');
    setCopied(true); setTimeout(() => setCopied(false), 2000);
  };
  const submit = async () => {
    setErr(''); setBusy(true);
    try {
      // 3 ธ.ค.: wait_transfer = ร้านยังไม่ได้การ์ด จนลูกค้ากด "✅ โอนเหรียญเรียบร้อยแล้ว"
      const body = { game, game_id: gameId, coins: String(regOnly ? (info?.min_coins || unit) : coins), wait_transfer: true,
        ...(needFull ? { full_account: fullDigits } : {}),
        ...(info?.registered && canPickAcct && activePick != null ? { account_pick: activePick } : {}) };
      if (needKyc) {
        body.kyc = { name: kyc.name.trim(), phone, national_id: needId ? kyc.nid : '', bank: kyc.bank, account: acct, image: needId ? kyc.image : '',
          extra_ids: extraIds, account_pick: needFields ? undefined : (pick ?? info?.accounts?.[0]?.i), adult: kyc.adult, consent: kyc.consent, accept: info.terms_version };
      }
      const d = await (await fetch('/api/sell', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();
      if (d.status === 'ok') {
        if (d.token) saveSellReq({
          code: d.code, token: d.token, game, coins, payTo: payTo || d.bank_hint || '', estThb: d.est_thb ?? est ?? null,
          payoutResumeAt: d.payout_resume_at || null,
          nightStart: d.night_start || info?.night_start || '03:00',
          nightEnd: d.night_end || info?.night_end || '09:00',
          at: Date.now(),
        });
        rememberSellId(game, gameId);
        setDone(d);
      }
      else if (d.status === 'need_kyc') { setInfo((i) => ({ ...i, registered: false })); setReviewing(false); }
      else if (d.status === 'need_verify') { setVerifyId(d.seller_id || '-'); setReviewing(false); window.scrollTo(0, 0); }
      else if (d.status === 'need_account') { setNeedAcct({ bank: d.bank, hint: d.hint }); setErr(d.message || ''); setReviewing(false); }
      else setErr(d.message || 'ส่งไม่สำเร็จ กรุณาลองใหม่');
    } catch { setErr('เชื่อมต่อร้านไม่ได้ กรุณาลองใหม่'); }
    setBusy(false);
  };

  const field = { display: 'flex', flexDirection: 'column', gap: 6, marginTop: 14 };
  const box = { borderRadius: 16, padding: '14px 16px', marginTop: 14 };
  const shopIdBox = info?.receive_id ? (
    <>
      {nightMode && <NightCutoffBanner start={nightStart} end={nightEnd} />}
      <div style={{ ...box, border: '2px solid var(--bad)', background: 'var(--bad-bg)' }}>
        <b style={{ font: '700 15px/1.3 Prompt,sans-serif', color: 'var(--bad)' }}>🚨 โอนเหรียญ {coins ? fmtM(coins) : ''} เข้าไอดีร้านนี้</b>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginTop: 8 }}>
          <div><small style={{ color: 'var(--muted)' }}>ไอดี {game === 'siam' ? 'Siam' : 'Royal'} ของร้าน</small>
            <div style={{ font: '800 28px/1.1 Prompt,sans-serif', letterSpacing: 1, color: 'var(--ink)' }}>{info.receive_id}</div></div>
          <button type="button" className="bs-btn primary" style={{ width: 'auto', padding: '10px 14px', fontSize: 14 }} onClick={copyId}>
            {copied ? 'คัดลอกแล้ว ✓' : '📋 คัดลอก ID'}</button>
        </div>
        <small style={{ display: 'block', marginTop: 8, color: 'var(--ink)' }}>โอนเหรียญในเกมให้เสร็จก่อน แล้วค่อยกดปุ่ม "ส่งคำขอฝากขาย" ด้านล่าง</small>
      </div>
    </>
  ) : null;

  if (showExample) {
    return (
      <div className="bs-page"><style>{STYLE_CSS}</style><div className="bs-wrap"><div className="bs-card">
        <h1 className="bs-h2">📖 ตัวอย่างรูปที่ต้องส่ง</h1>
        <div style={{ marginTop: 14 }}><SellExample /></div>
        <div className="bs-alert info" style={{ marginTop: 14 }}>
          <b>ถ่ายรูปเดียว ให้เห็นครบ 2 อย่าง</b><br />
          1) บัตรประชาชน<b>ตัวจริง</b> วางให้เห็นทั้งใบ อ่านชื่อและเลขบัตรได้<br />
          2) กระดาษขาว <b>เขียนด้วยลายมือ</b> ว่า "{SELL_NOTE}" แล้ว<b>ลงชื่อจริง + วันที่ที่ถ่าย</b><br />
          ชัด ไม่มืด ไม่เบลอ ไม่มีนิ้วบังบัตร
        </div>
        <div className="bs-alert bad" style={{ marginTop: 10 }}>ไม่เขียนด้วยลายมือ / ใช้รูปบัตรที่ถ่ายไว้เก่า / รูปถ่ายจากจอ = <b>ไม่อนุมัติทุกกรณี</b></div>
        <button type="button" className="bs-btn primary" style={{ marginTop: 16 }} onClick={() => setShowExample(false)}>เข้าใจแล้ว กลับไปกรอก</button>
      </div></div></div>
    );
  }

  return (
    <div className="bs-page">
      <style>{STYLE_CSS}</style>
      <div className="bs-wrap">
        <div className="bs-head"><div className="bs-logo"><i>B</i>BOSS STORE</div>
          <div className="bs-toolrow">
            <a href="/" className="bs-pill" style={{ textDecoration: 'none' }}>← กลับหน้าเติมเหรียญ</a>
            <ThemeToggle theme={theme} onToggle={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))} />
          </div>
        </div>
        <div className="bs-card">
          <ModeTabs active="sell" />
          <h1 className="bs-h2">💰 ฝากขายเหรียญกับร้าน</h1>
          <p className="bs-sub">โอนเหรียญเข้าไอดีร้านเพื่อฝากขาย · ร้านโอนเงินทดรอง (หักค่าบริการแล้ว) เข้าบัญชีที่ลงทะเบียนไว้</p>

          {/* 8 ธ.ค. ร้านสั่ง: แบนเนอร์เตือนช่วงเวลานอกรอบโอน (03:00–09:00 น.) ด้านบนฟอร์ม */}
          {nightMode && !done && <NightCutoffBanner start={nightStart} end={nightEnd} />}

          {/* 3 ธ.ค. + 5 ธ.ค.: ป้ายปิดรับฝากขาย + เวลาเปิด + นาฬิกานับถอยหลัง (ถึงเวลาเปิดเองอัตโนมัติ) */}
          {info && !info.open && !checking && (
            <SellClosedBox info={info} onReopen={() => setRecheck((n) => n + 1)} />)}
          {/* 1 ธ.ค. ร้านสั่ง: ประวัติเป็นปุ่ม ลูกค้ากดดูเอง (ไม่โชว์สลิปใหญ่ค้างบนหน้า) */}
          {/* 3 ธ.ค. ร้านสั่ง: คำขอ 24 ชม. ล่าสุด (ยังรอกดโอนเหรียญ/รอร้านโอนเงิน) โชว์บนสุดเสมอ ไม่ซ่อนในประวัติ */}
          {!done && !reviewing && activeReqs.length > 0 && (
            <div style={{ marginTop: 12 }}>
              <b style={{ font: '700 15px/1.3 Prompt,sans-serif' }}>📌 คำขอล่าสุดของคุณ</b>
              {activeReqs.map((r) => (
                <SellStatus
                  key={r.code}
                  req={r}
                  compact
                  hideDone
                  payTo={r.payTo || payTo}
                  estThb={r.estThb ?? null}
                  onStatus={(s) => {
                    const waiting = s?.status === 'pending' && s?.transferred === false;
                    setActiveWaitMap((prev) => (prev[r.code] === waiting ? prev : { ...prev, [r.code]: waiting }));
                  }}
                />
              ))}
            </div>)}
          {!done && !reviewing && oldReqs.length > 0 && (
            <div style={{ marginTop: 12 }}>
              <button type="button" className="bs-btn ghost" onClick={() => setShowHist((v) => !v)}
                style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span>📜 {info && !info.open ? 'ดูประวัติการฝากขายเดิมของคุณ' : 'ประวัติการฝากขายเก่า'} ({oldReqs.length})</span><span>{showHist ? '▲' : '▼'}</span></button>
              {showHist && oldReqs.map((r) => <SellStatus key={r.code} req={r} compact payTo={r.payTo || payTo} estThb={r.estThb ?? null} />)}
            </div>)}

          {done ? (
            <div style={{ marginTop: 16 }}>
              {/* 3 ธ.ค. ร้านสั่ง: ยุบกล่องเขียวรวมกับกล่องสถานะ (ยอด+บัญชีอยู่ในกล่องเดียว) · กล่องเขียวเหลือเฉพาะบอทรุ่นเก่า/ไม่มี token */}
              {(done.transferred === undefined || !done.token) && (
              <div className="bs-alert good"><b>✅ ส่งคำขอแล้ว · รหัส #{done.code}</b><br />
                ร้านตรวจเหรียญเข้าแล้วจะโอนเงินทดรอง{done.est_thb ? <> ยอดที่จะได้รับ <b>{fmtBaht(done.est_thb)} บาท</b></> : ''} เข้าบัญชี {payTo || 'ที่ลงทะเบียนไว้'}
                {(needKyc || info?.pending) && done.approved === false ? <><br />ผู้ฝากขายใหม่: ร้านตรวจบัตรและลายมือก่อนโอนเงินครั้งแรก</> : null}
                {/* บอทรุ่นเก่า (ไม่รู้จักปุ่มโอนเรียบร้อย) → โชว์ไอดีร้านตรงนี้แทน */}
                {done.transferred === undefined && done.receive_id ? <><br />🚨 โอนเหรียญเข้าไอดีร้าน <b>{done.receive_id}</b></> : null}</div>)}
              {/* 29 พ.ย. ร้านสั่ง: ผู้ฝากขายครั้งแรกที่รอตรวจ → ปุ่มทักแชทร้าน เหมือนหน้าซื้อ */}
              {done.approved === false && (
                <div className="bs-alert warn" style={{ marginTop: 10 }}>
                  <b>ฝากขายครั้งแรก ทักแชทร้านพร้อมรหัส #{done.code} เพื่อให้ตรวจเร็วขึ้น</b>
                  <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
                    <a className="bs-btn" style={{ flex: 1, background: '#06C755', color: '#fff' }} href={LINE_OA_URL} target="_blank" rel="noopener noreferrer">LINE</a>
                    <a className="bs-btn" style={{ flex: 1, background: '#0084FF', color: '#fff' }} href={MESSENGER_URL} target="_blank" rel="noopener noreferrer">
                      Messenger<span className="bs-badge" style={{ marginLeft: 6, background: '#fff', whiteSpace: 'nowrap', flex: 'none', padding: '4px 7px' }}>เร็วสุด</span>
                    </a>
                  </div>
                </div>
              )}
              {done.token && (
                <SellStatus
                  req={{
                    code: done.code, token: done.token, game, coins,
                    payoutResumeAt: done.payout_resume_at || null,
                    nightStart: done.night_start || nightStart,
                    nightEnd: done.night_end || nightEnd,
                  }}
                  payTo={payTo}
                  estThb={done.est_thb}
                  onStatus={setDoneSt}
                />
              )}
              {!(doneSt?.status === 'pending' && doneSt?.transferred === false) && (done.transferred !== false || doneSt) && (
                <button type="button" className="bs-btn ghost" style={{ marginTop: 12 }} onClick={() => { setDone(null); setCoins(0); setCustom(''); setReviewing(false); }}>ฝากขายเพิ่ม</button>
              )}
            </div>
          ) : reviewing ? (
            <div style={{ marginTop: 14 }}>
              <div className="bs-alert warn"><b>🔎 อ่านทวนก่อนยืนยัน</b> ตรวจให้ตรงกับความจริง</div>
              <div style={{ ...box, background: 'var(--card2)', border: '1px solid var(--line)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}><span>ชื่อ-นามสกุล</span><b>{kyc.name}</b></div>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 6 }}><span>เบอร์โทร</span><b>{phone.replace(/(\d{3})(\d{3})(\d{4})/, '$1-$2-$3')}</b></div>
                <div style={{ ...box, background: 'var(--card)', border: '1.5px solid var(--gold)' }}>
                  <small>ธนาคาร · เลขบัญชี (ล็อกหลังยืนยัน แก้ได้ผ่านแอดมินเท่านั้น)</small>
                  <div style={{ fontWeight: 700 }}>{bank?.name}</div>
                  <div style={{ font: '800 26px/1.2 Prompt,sans-serif', letterSpacing: 1 }}>{acct.replace(/(\d{3})(\d)(\d{5})(\d+)/, '$1 $2 $3 $4')}</div>
                  <small style={{ color: 'var(--bad)' }}>ร้านโอนเข้าบัญชีนี้เท่านั้น · {needId ? 'ชื่อบัญชีต้องตรงกับบัตรประชาชน' : 'ชื่อบัญชีต้องตรงกับบัญชีที่เคยโอนเติมเหรียญให้ไอดีนี้'}</small>
                </div>
                <div style={{ ...box, background: 'var(--card)', border: '1.5px solid var(--gold)' }}>
                  <small>ไอดีเกมที่ใช้ฝากขาย</small>
                  <div style={{ font: '800 24px/1.2 Prompt,sans-serif' }}>{[gameId, ...extraIds].join(' · ')}</div>
                </div>
              </div>
              {nightMode && !regOnly && (
                <div style={{ marginTop: 12, padding: '10px 12px', borderRadius: 12, border: '1.5px solid #f59e0b',
                  background: 'rgba(245,158,11,.16)', color: '#f59e0b', font: '700 13.5px/1.45 Prompt,sans-serif' }}>
                  🌙 รายการนี้จะได้รับเงินรอบเช้า {nightEnd} น.
                </div>
              )}
              {err && <div className="bs-alert bad" style={{ marginTop: 12 }}>{err}</div>}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: 10, marginTop: 16 }}>
                <button type="button" className="bs-btn ghost" onClick={() => setReviewing(false)}>✏️ แก้ไข</button>
                <button type="button" className="bs-btn primary" disabled={busy} onClick={submit}>{busy ? 'กำลังส่ง...' : '✅ ถูกต้อง · ส่งคำขอฝากขาย'}</button>
              </div>
            </div>
          ) : info && !info.open && !checking ? null : hasActiveTransfer && !showNewForm ? (
            <div style={{ marginTop: 14 }}>
              <button type="button" className="bs-btn ghost" onClick={() => setShowNewForm(true)}>
                ➕ ฝากขายเพิ่ม / สร้างคำขอใหม่
              </button>
            </div>
          ) : (
            <>
              <div style={field}>
                <div className="bs-label">เกม</div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  {['royal', 'siam'].map((g) => (
                    // 2 ธ.ค. ร้านสั่ง: ปุ่มเลือกเกมหน้าตาเหมือนหน้าเติมเหรียญ (จุดสี + ป้าย "เลือกอยู่" + บรรทัดรอง)
                    <button key={g} type="button" className="bs-opt" role="radio" aria-checked={game === g} onClick={() => setGame(g)}>
                      {game === g && <span className="bs-tag">เลือกอยู่</span>}
                      <b><span className="bs-gdot" style={{ background: g === 'siam' ? 'var(--siam)' : 'var(--royal)' }} />{g === 'siam' ? 'Siam' : 'Royal'}</b>
                      <span className="s">ขั้นต่ำ {g === 'siam' ? '100M' : '1M'}</span></button>))}
                </div>
              </div>
              <label style={field}><span className="bs-label">ไอดีเกมที่จะโอนเหรียญมาฝากขาย<small>ตัวเลข 4–12 หลัก</small></span>
                <input ref={idInputRef} className="bs-input" inputMode="numeric" maxLength={12} value={gameId} placeholder="กรอกไอดีของคุณ เช่น 12345678"
                  onChange={(e) => setGameId(e.target.value.replace(/\D/g, ''))} /></label>
              {(recentIds[game] || []).length > 0 && (
                <div className="bs-recent">
                  <span className="lbl">ไอดีที่เคยใช้</span>
                  {(recentIds[game] || []).map((id) => (
                    <span key={id} className={'chip' + (id === gameId ? ' on' : '')}>
                      <button type="button" className="id" onClick={() => setGameId(id)}>{id}</button>
                      <button type="button" className="x" aria-label={`ลบไอดี ${id} ออกจากประวัติ`} onClick={() => forgetSellId(game, id)}>×</button>
                    </span>
                  ))}
                </div>
              )}
              {idOk && info?.open && lookNow.status === 'checking' && (
                <div className="bs-alert info" style={{ marginTop: 8, display: 'flex', gap: 8, alignItems: 'center' }}>
                  <Loader2 className="w-5 h-5 bs-spin shrink-0" /> กำลังค้นหาไอดีนี้ในเกม...</div>)}
              {idOk && info?.open && lookNow.status === 'found' && (
                <div className="bs-alert good" style={{ marginTop: 8 }}>
                  <b>✓ พบไอดีนี้ในเกม</b> · ตรวจว่าเป็นตัวละครของคุณ
                  {lookNow.image && <img src={lookNow.image} alt="ตัวละครของไอดีนี้" style={{ display: 'block', width: '100%', marginTop: 8, borderRadius: 10 }} />}
                </div>)}
              {idOk && info?.open && lookNow.status === 'not_found' && (
                <div className="bs-alert bad" style={{ marginTop: 8 }}>
                  <b>❌ ไม่พบไอดีนี้ในเกม</b> กรุณาตรวจไอดีอีกครั้ง (ดูในหน้าโปรไฟล์เกม)
                  <button type="button" className="bs-link" style={{ display: 'block', marginTop: 8, color: 'inherit', fontSize: 12.5 }}
                    onClick={() => { setGameId(''); setTimeout(() => idInputRef.current?.focus(), 50); }}>เปลี่ยนไปใช้ไอดีอื่น</button>
                </div>)}
              {idOk && info?.open && lookNow.status === 'low_vip' && (
                <div className="bs-alert bad" style={{ marginTop: 8 }}>
                  <b>❌ ไอดีนี้ VIP {lookNow.vip ?? '-'} · เกม {game === 'siam' ? 'Siam' : 'Royal'} ต้อง VIP {lookNow.vipMin || (game === 'siam' ? 3 : 5)} ขึ้นไปจึงจะฝากขายเหรียญได้</b>
                  {lookNow.image && <img src={lookNow.image} alt="ตัวละครของไอดีนี้" style={{ display: 'block', width: '100%', marginTop: 8, borderRadius: 10 }} />}
                  <button type="button" className="bs-link" style={{ display: 'block', marginTop: 8, color: 'inherit', fontSize: 12.5 }}
                    onClick={() => { setGameId(''); setTimeout(() => idInputRef.current?.focus(), 50); }}>เปลี่ยนไปใช้ไอดีอื่น</button>
                </div>)}
              {noBuy && (
                <div className="bs-alert bad" style={{ marginTop: 8, textAlign: 'center' }}>
                  <div style={{ fontSize: 22, lineHeight: 1.1 }} aria-hidden="true">🔒</div>
                  <b style={{ display: 'block', marginTop: 4 }}>ไอดีนี้ไม่มีประวัติเติมกับร้านใน {info.recent_buy_days || 30} วัน</b>
                  <div style={{ marginTop: 4 }}>เพื่อป้องกันมิจฉาชีพและผูกบัญชีรับเงินอัตโนมัติ<br />กรุณาเติมเหรียญกับร้าน<b>ขั้นต่ำ 20 บาท</b> ก่อนฝากขายครับ</div>
                  <a href="/" className="bs-btn primary" style={{ marginTop: 10, textDecoration: 'none' }}>🪙 ไปเติมเหรียญ 20 บาท (ผูกบัญชีทันที)</a>
                  <button type="button" className="bs-link muted" style={{ display: 'inline-block', marginTop: 10, fontSize: 12.5 }}
                    onClick={() => { setGameId(''); setTimeout(() => idInputRef.current?.focus(), 50); }}>เปลี่ยนไปใช้ไอดีอื่น</button>
                </div>)}
              {idOk && info?.open && info.registered && !showVerify && (
                <div className={`bs-alert ${info.pending ? 'warn' : 'good'}`} style={{ marginTop: 8 }}>
                  {info.pending ? `⏳ ลงทะเบียนแล้ว · รอร้านตรวจ${needId ? 'บัตร' : 'ข้อมูล'} (ฝากขายได้ ร้านโอนเงินหลังตรวจ)` : '✓ ลงทะเบียนแล้ว'} · ร้านโอนเข้าบัญชี {pickedAcc ? `${pickedAcc.bank} ${pickedAcc.account} (${pickedAcc.first_name || '-'})` : (info.payout ? `${info.payout.bank} ${info.payout.account} (${info.payout.first_name || '-'})` : (info.bank_hint || 'ที่ลงทะเบียนไว้'))}</div>)}
              {idOk && info?.open && info.registered && !showVerify && canPickAcct && (
                <div style={{ ...field, marginTop: 10 }}>
                  <span className="bs-label">🏦 เลือกบัญชีรับเงิน <small>กดสลับบัญชีที่เคยเติมได้</small></span>
                  {(info.accounts || []).map((a) => {
                    const on = activePick === a.i;
                    return (
                      <button key={a.i} type="button" className="bs-opt" role="radio" aria-checked={on}
                        style={{ textAlign: 'left', padding: '11px 14px' }} onClick={() => { setPick(a.i); setFullAcct(''); setNeedAcct(null); }}>
                        {on && <span className="bs-tag">เลือกอยู่</span>}
                        <b>{a.wallet ? '💳' : '🏦'} {a.bank || 'ธนาคาร'} {a.account}</b>
                        <span className="s">ชื่อ {a.first_name || '-'}{a.wallet ? ' · ขั้นต่ำ 100฿ ปัดลงท้าย 0' : ''}</span>
                      </button>);
                  })}
                </div>)}
              {idOk && info?.open && info.registered && !showVerify && fullBox}

              {showVerify && (
            <div style={{ marginTop: 16 }}>
              <style>{NUDGE_CSS}</style>
              {/* 5 ธ.ค. ร้านสั่ง: เอาวงกลมหมุนออก (กันคนเข้าใจผิดว่านั่งรอเฉยๆ) + ใส่เอฟเฟกต์เด้งที่ปุ่มแชต + ย้ำว่าต้องทักแม้เพิ่งยืนยันฝั่งซื้อมาแล้ว */}
              {(() => {
                const sid = verifyId && verifyId !== '-' ? verifyId : info?.seller_id;
                // 16 ธ.ค. ร้านสั่ง: ข้อความเดียวกับฝั่งเติม (ฝากขายยังไม่มีเลขออเดอร์ → ใช้รหัสผู้ฝากขาย)
                const msg = `คัดลอกข้อความนี้ส่งให้แอดมินเพื่อยืนยันตัวตนเติมหรือขายครั้งแรก${sid ? ` ออเดอร์ ${sid}` : ''} ไอดี ${gameId}`;
                return (
                  <div className="bs-alert warn" style={{ border: '2px solid var(--warn)' }}>
                    <b style={{ font: '800 17px/1.4 Prompt,sans-serif' }}>📩 ฝากขายครั้งแรก · ต้องทักแอดมินก่อน</b>
                    <div style={{ marginTop: 8, padding: '9px 11px', borderRadius: 10, border: '1.5px solid var(--bad)', background: 'var(--bad-bg)', color: 'var(--bad)', font: '700 13px/1.45 Prompt,sans-serif' }}>
                      ⚠️ ต้องทักแชทส่งข้อความด้านล่างให้แอดมินก่อน<br />
                      หากไม่ทัก แอดมินจะยังไม่กดอนุมัติ (แม้เพิ่งทักยืนยันฝั่งเติมเหรียญมาแล้ว)
                    </div>
                    <div style={{ marginTop: 10, fontWeight: 700 }}>1. กดคัดลอกข้อความนี้</div>
                    <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 6, padding: '10px 12px', borderRadius: 10,
                      background: 'rgba(0,0,0,.25)', border: '1px dashed currentColor' }}>
                      <b style={{ flex: 1, wordBreak: 'break-word', color: 'var(--text, #fff)' }}>{msg}</b>
                      <button type="button" className="bs-btn primary" style={{ width: 'auto', flex: 'none', padding: '8px 12px', margin: 0 }}
                        onClick={async (e) => { const b = e.currentTarget; await copyToClipboard(msg); b.textContent = '✓ คัดลอกแล้ว'; setTimeout(() => { b.textContent = '📋 คัดลอก'; }, 2000); }}>
                        📋 คัดลอก</button>
                    </div>
                    <div style={{ marginTop: 10, fontWeight: 700 }}>2. กดปุ่มด้านล่าง ส่งข้อความให้แอดมินทันที</div>
                    <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                      <a className="bs-btn upload-nudge" style={{ flex: 1, background: '#06C755', color: '#fff' }} href={LINE_OA_URL} target="_blank" rel="noopener noreferrer">ทัก LINE</a>
                      <a className="bs-btn upload-nudge" style={{ flex: 1, background: '#0084FF', color: '#fff' }} href={MESSENGER_URL} target="_blank" rel="noopener noreferrer">
                        Messenger<span className="bs-badge" style={{ marginLeft: 6, background: '#fff', whiteSpace: 'nowrap', flex: 'none', padding: '4px 7px' }}>เร็วสุด</span>
                      </a>
                    </div>
                    {info?.payout && <div style={{ marginTop: 10 }}>🏦 ร้านจะโอนเข้า <b>{info.payout.bank} {info.payout.account}</b> · {info.payout.first_name || '-'}</div>}
                    <div style={{ marginTop: 8 }}><b style={{ color: 'var(--bad)' }}>⛔ ยังไม่ต้องโอนเหรียญ จนกว่าแอดมินยืนยัน</b></div>
                    <div style={{ marginTop: 4, opacity: .85 }}>ยืนยันครั้งเดียว ครั้งต่อไปฝากขายได้ทันที</div>
                  </div>);
              })()}
              <p className="bs-cap" style={{ marginTop: 10, lineHeight: 1.5 }}>
                หลังทักแชตและแอดมินอนุมัติแล้ว หน้านี้จะเปิดให้ฝากขายเองอัตโนมัติ
              </p>
              <div style={{ marginTop: 4, textAlign: 'center' }}>
                <button type="button" className="bs-link muted" style={{ fontSize: 12.5 }} onClick={() => setRecheck((n) => n + 1)}>
                  ทักแอดมินแล้ว? กดตรวจสถานะอีกครั้ง
                </button>
              </div>
            </div>
              )}
              {/* 3 ธ.ค. ร้านสั่ง: หน้าแรกกรอกไอดีอย่างเดียว · ตรวจไอดีเสร็จแล้วค่อยโชว์จำนวนเหรียญ/ลงทะเบียน/ปุ่มส่ง (ไม่ให้ดูกลับไปกลับมา) */}
              {!showVerify && !blocked && idDone && (<>
              {/* 3 ธ.ค. ร้านสั่ง: ลบกล่อง "กติกาเกมก่อนฝากขาย" (VIP ไม่ถึงขึ้นตอนกรอกไอดีอยู่แล้ว) */}

              {!regOnly && (<>
              <div style={field}>
                <div className="bs-label">จำนวนเหรียญที่ต้องการฝากขาย (หน่วย M)<small>พิมพ์เองได้</small></div>
                {/* 3 ธ.ค.: กรอกเป็นหน่วย M (พิมพ์เองได้ + ปุ่ม -/+ + ปุ่มแพ็กลัด + แปลงเลขเต็มอัตโนมัติถ้าลูกค้าชินแบบเก่า) */}
                {(() => {
                  const stepM = game === 'siam' ? 100 : 1;
                  const minCoins = info?.min_coins || unit;
                  const minM = Math.max(1, Math.round(minCoins / 1_000_000));
                  const maxM = game === 'siam' ? 100000 : 1000;
                  const fullThreshold = game === 'siam' ? 10_000_000 : 100_000;
                  const applyM = (mVal) => {
                    const clamped = Math.max(minM, Math.min(maxM, Number(mVal.toFixed(2))));
                    setCustom(String(clamped));
                    setCoins(Math.round(clamped * 1_000_000));
                  };
                  const stepBy = (delta) => {
                    const curM = coins > 0 ? coins / 1_000_000 : 0;
                    if (curM <= 0) { applyM(minM); return; }
                    applyM(curM + delta);
                  };
                  const onChangeM = (raw) => {
                    const cleaned = raw.replace(/,/g, '').replace(/[^\d.]/g, '').replace(/(\..*)\./g, '$1').slice(0, 13);
                    setCustom(cleaned);
                    const v = Number(cleaned);
                    if (!cleaned || !(v > 0)) { setCoins(0); return; }
                    if (v >= fullThreshold) setCoins(Math.round(v));
                    else setCoins(Math.round(v * 1_000_000));
                  };
                  const onBlurM = () => {
                    const v = Number(String(custom).replace(/,/g, ''));
                    if (v >= fullThreshold) {
                      const m = Number((Math.round(v) / 1_000_000).toFixed(2));
                      setCustom(String(m));
                    }
                    if (coins >= minCoins) goNext();
                  };
                  return (<>
                    <div style={{ display: 'flex', alignItems: 'stretch', gap: 8 }}>
                      <button type="button" className="bs-btn ghost" aria-label={`ลด ${stepM}M`}
                        style={{ width: 'auto', flex: 'none', padding: '10px 14px', fontSize: 14, borderRadius: 13 }}
                        onClick={() => stepBy(-stepM)}>-{stepM}M</button>
                      <div style={{ position: 'relative', flex: 1, minWidth: 0 }}>
                        <input className="bs-input" type="text" inputMode="decimal" enterKeyHint="next"
                          aria-label="จำนวนเหรียญหน่วย M"
                          style={{ fontSize: 20, textAlign: 'center', paddingRight: 36 }}
                          value={custom}
                          placeholder={`ขั้นต่ำ ${minM}`}
                          onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
                          onBlur={onBlurM}
                          onChange={(e) => onChangeM(e.target.value)} />
                        <span aria-hidden="true" style={{ position: 'absolute', right: 12, top: '50%', transform: 'translateY(-50%)',
                          font: '800 16px/1 Prompt,sans-serif', color: 'var(--gold)', pointerEvents: 'none' }}>M</span>
                      </div>
                      <button type="button" className="bs-btn ghost" aria-label={`เพิ่ม ${stepM}M`}
                        style={{ width: 'auto', flex: 'none', padding: '10px 14px', fontSize: 14, borderRadius: 13 }}
                        onClick={() => stepBy(stepM)}>+{stepM}M</button>
                    </div>
                    {coins > 0 && (
                      <small style={{ color: minOk ? 'var(--muted)' : 'var(--bad)', textAlign: 'center' }}>
                        {minOk ? `= ${coins.toLocaleString()} เหรียญ` : `ขั้นต่ำ ${minM.toLocaleString()}M (${minCoins.toLocaleString()} เหรียญ)`}
                      </small>
                    )}
                  </>);
                })()}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 8 }}>
                  {(info?.packages || (game === 'siam' ? [100, 500, 1000, 2000, 5000, 10000] : [1, 5, 10, 20, 50, 100])).map((m) => {
                    const c = m * 1_000_000;
                    const rawThb = info?.rate ? (c / unit) * Number(info.rate) : null;
                    const shownThb = rawThb != null && isWallet ? Math.floor(Math.round(rawThb * 100) / 100 / 10) * 10 : rawThb;
                    const tooLowWallet = isWallet && shownThb != null && shownThb < 100;
                    const on = coins === c;
                    return (
                      <button key={m} type="button" className="bs-opt" aria-checked={on} disabled={tooLowWallet}
                        style={{ textAlign: 'center', padding: '10px 6px' }}
                        onClick={() => { setCoins(c); setCustom(String(m)); goNext(); }}>
                        <b style={{ justifyContent: 'center' }}>{m.toLocaleString()}M</b>
                        {tooLowWallet ? <span className="s" style={{ color: 'var(--warn)' }}>วอเล็ต ≥ 100฿</span>
                          : shownThb != null ? <span className="s">{fmtBaht(shownThb)} บาท</span> : null}
                      </button>);
                  })}
                </div>
              </div>

              <div ref={nextRef} style={{ scrollMarginTop: 12 }} />
              {coins > 0 && minOk && (
                <div style={{ ...box, textAlign: 'center', background: 'color-mix(in srgb,var(--gold) 14%,transparent)', border: '1.5px solid color-mix(in srgb,var(--gold) 50%,transparent)' }}>
                  <div style={{ font: '800 20px/1.3 Prompt,sans-serif' }}>{est ? <>ยอดที่จะได้รับ {fmtBaht(est)} บาท</> : <>ฝากขาย {fmtM(coins)} เหรียญ</>}</div>
                  <small style={{ color: 'var(--muted)' }}>{coins.toLocaleString()} เหรียญ · หักค่าบริการแล้ว · ร้านโอนเข้าบัญชีที่ลงทะเบียนไว้ของคุณ</small>
                  {isWallet && estRaw != null && (
                    <div style={{ marginTop: 8, padding: '8px 10px', borderRadius: 10, border: '1.5px solid var(--bad)', background: 'var(--bad-bg)',
                      color: 'var(--ink)', font: '700 14px/1.45 Prompt,sans-serif' }}>
                      💳 รับเงินเข้าทรูมันนี่ วอเล็ต: ยอดโอนปัดลงให้ลงท้ายด้วย 0
                      {Math.abs(estRaw - est) > 0.001 ? ` (${fmtBaht(estRaw)} → ${fmtBaht(est)} บาท)` : ''} · ขั้นต่ำ 100 บาท
                    </div>)}
                </div>)}
              </>)}

              {needKyc && (
                <div style={{ marginTop: 18, paddingTop: 14, borderTop: '1.5px dashed var(--line)' }}>
                  <div className="bs-label">📝 ลงทะเบียนผู้ฝากขาย (ครั้งแรกครั้งเดียว)</div>
                  {needFields && (
                    <div className="bs-alert bad"><b>⛔ ร้านรับฝากขายเฉพาะผู้ที่อายุ 18 ปีขึ้นไป</b><br />
                      {needId ? 'ชื่อบัญชีรับเงินต้องตรงกับบัตรประชาชน'
                        : 'ใช้บัญชีชื่อเดียวกับที่เคยโอนเติมเหรียญให้ไอดีนี้ = อนุมัติเร็ว · ชื่อไม่ตรง/ไม่เคยเติม = รอแอดมินตรวจ'}</div>
                  )}
                  {needFields ? (<>
                  <label style={field}><span className="bs-label">ชื่อ-นามสกุล ({needId ? 'ตามบัตรประชาชน' : 'ตรงกับชื่อบัญชีธนาคาร'})</span>
                    <input className="bs-input" style={{ fontSize: 16 }} value={kyc.name} onChange={(e) => setKyc({ ...kyc, name: e.target.value })} /></label>
                  <label style={field}><span className="bs-label">เบอร์โทรศัพท์</span>
                    <input className="bs-input" inputMode="tel" maxLength={12} value={kyc.phone} placeholder="0812345678" onChange={(e) => setKyc({ ...kyc, phone: e.target.value.replace(/[^\d-]/g, '') })} /></label>
                  {needId && <label style={field}><span className="bs-label">เลขบัตรประชาชน 13 หลัก</span>
                    <input className="bs-input" inputMode="numeric" maxLength={17} value={kyc.nid} onChange={(e) => setKyc({ ...kyc, nid: e.target.value.replace(/[^\d-]/g, '') })} />
                    {kyc.nid.replace(/\D/g, '').length === 13 && !thaiIdOk(kyc.nid) && <small style={{ color: 'var(--bad)' }}>เลขบัตรไม่ถูกต้อง</small>}</label>}
                  <div style={field}><span className="bs-label">ธนาคารที่รับเงิน</span>
                    <BankPicker value={kyc.bank} onPick={(b) => setKyc({ ...kyc, bank: b })} placeholder="เลือกธนาคาร" otherLabel="อื่นๆ" /></div>
                  <label style={field}><span className="bs-label">เลขบัญชีรับเงิน</span>
                    <input className="bs-input" inputMode="numeric" maxLength={18} value={kyc.account} onChange={(e) => setKyc({ ...kyc, account: e.target.value.replace(/[^\d-]/g, '') })} />
                    <small style={{ color: 'var(--muted)' }}>🔒 เลขบัญชีถูกล็อกหลังยืนยัน แก้ไขเองไม่ได้ (ติดต่อแอดมิน)</small></label>
                  <div style={field}><span className="bs-label">ไอดีเกมเพิ่มเติม (ถ้ามี · ได้อีก 3)</span>
                    {kyc.extra.map((x, i) => (
                      <div key={i} style={{ display: 'flex', gap: 6 }}>
                        <input className="bs-input" inputMode="numeric" maxLength={12} value={x}
                          onChange={(e) => setKyc({ ...kyc, extra: kyc.extra.map((y, j) => (j === i ? e.target.value.replace(/\D/g, '') : y)) })} />
                        <button type="button" className="bs-btn ghost" style={{ width: 52 }} aria-label="ลบไอดีนี้" onClick={() => setKyc({ ...kyc, extra: kyc.extra.filter((_, j) => j !== i) })}>×</button>
                      </div>))}
                    {kyc.extra.length < 3 && <button type="button" className="bs-btn ghost" onClick={() => setKyc({ ...kyc, extra: [...kyc.extra, ''] })}>+ เพิ่มไอดีเกม</button>}
                  </div>

                  </>) : (
                    <div style={field}>
                      <span className="bs-label">1. เลือกบัญชีที่จะให้ร้านโอนเงินเข้า</span>
                      {(info?.accounts || []).length === 0 && (
                        <div className="bs-alert bad">ไม่พบบัญชีที่เคยเติมของไอดีนี้ กรุณาทักแชทร้าน</div>)}
                      {(info?.accounts || []).map((a) => {
                        // 3 ธ.ค. ร้านสั่ง: เลือกบัญชีบนสุดไว้ก่อนเสมอ + ป้าย "เลือกอยู่" (เหมือนปุ่มเลือกเกม) · ส่งไปบอทก็ใช้บัญชีบนสุดอยู่แล้ว
                        const on = (pick ?? info.accounts[0]?.i) === a.i;
                        return (
                          <button key={a.i} type="button" className="bs-opt" role="radio" aria-checked={on}
                            style={{ textAlign: 'left', padding: '12px 14px' }} onClick={() => setPick(a.i)}>
                            {on && <span className="bs-tag">เลือกอยู่</span>}
                            <b>{a.bank || 'ธนาคาร'} {a.account}</b>
                            <span className="s">ชื่อ {a.first_name || '-'}</span>
                          </button>);
                      })}
                      {(info?.accounts || []).length > 1 && <small style={{ color: 'var(--muted)' }}>มีหลายบัญชี เลือก 1 บัญชีที่จะให้ร้านโอนเงินให้</small>}
                      <small style={{ color: 'var(--muted)' }}>🔒 เลือกได้จากบัญชีที่เคยเติมเท่านั้น แก้ไข/เพิ่มบัญชีเองไม่ได้ (ติดต่อแอดมิน)</small>
                      {fullBox}
                    </div>)}
                  {needId && <div style={field}><span className="bs-label">📷 รูปยืนยันตัวตน (รูปเดียว)</span>
                    <button type="button" className="bs-btn" style={{ background: 'var(--warn-bg)', color: 'var(--warn)', border: '2px solid var(--warn)' }} onClick={() => setShowExample(true)}>
                      📖 ดูตัวอย่างรูปที่ต้องส่ง</button>
                    <div className="bs-alert info">ถ่ายรูปเดียวให้เห็น <b>บัตรประชาชนตัวจริง</b> + <b>กระดาษเขียนมือ</b> ว่า "{SELL_NOTE}" ลงชื่อจริง + วันที่ที่ถ่าย
                      <br /><b style={{ color: 'var(--bad)' }}>ไม่เขียนด้วยลายมือตามตัวอย่าง = ไม่อนุมัติ</b></div>
                    <input ref={fileRef} type="file" accept="image/*" capture="environment" hidden onChange={pickImage} />
                    <button type="button" className="bs-btn ghost" onClick={() => fileRef.current?.click()}>{kyc.image ? '✓ แนบรูปแล้ว (กดเพื่อเปลี่ยน)' : '🖼️ ถ่าย/แนบรูป'}</button>
                    {kyc.image && <img src={kyc.image} alt="รูปที่แนบ" style={{ width: '100%', borderRadius: 12 }} />}
                  </div>}

                  {/* 3 ธ.ค.: ย่อเงื่อนไขแบบกดเปิดอ่านได้ ไม่กินพื้นที่จอ · ยังคงส่งครบทั้ง 3 ค่า (adult, consent, accept) */}
                  <div style={{ marginTop: 14 }}>
                    {!needFields && <div className="bs-label" style={{ marginBottom: 6 }}>2. ยอมรับเงื่อนไข (ทำครั้งเดียว)</div>}
                    <label style={{ display: 'flex', gap: 10, alignItems: 'flex-start', fontSize: 13.5, lineHeight: 1.5, padding: '10px 12px', borderRadius: 12, background: 'var(--card2)', border: '1px solid var(--line)', cursor: 'pointer' }}>
                      <input type="checkbox" checked={kyc.adult && kyc.consent && kyc.accept}
                        onChange={(e) => setKyc({ ...kyc, adult: e.target.checked, consent: e.target.checked, accept: e.target.checked })}
                        style={{ width: 20, height: 20, marginTop: 2, flex: 'none' }} />
                      <span>ข้าพเจ้ามีอายุ 18 ปีขึ้นไป ยินยอมให้เก็บข้อมูลตาม PDPA{needId ? ' (รวมสำเนาบัตรประชาชน เข้ารหัส เปิดดูได้เฉพาะแอดมิน)' : ''} และยอมรับเงื่อนไขการฝากขาย (ค่าบริการ 21%)</span>
                    </label>
                    {info?.terms && (
                      <div style={{ marginTop: 6 }}>
                        <button type="button" className="bs-link muted" style={{ fontSize: 12.5 }} onClick={() => setShowTerms((v) => !v)}>
                          {showTerms ? 'ซ่อนเงื่อนไขฝากขาย ▲' : 'อ่านเงื่อนไขฝากขายฉบับเต็ม ▼'}
                        </button>
                        {showTerms && (
                          <div className="bs-alert info" style={{ marginTop: 8, maxHeight: 200, overflowY: 'auto', whiteSpace: 'pre-wrap' }}>
                            <b>เงื่อนไขฝากขาย</b><br />{info.terms}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* 3 ธ.ค.: ไอดีร้านย้ายไปโชว์หลังส่งคำขอ (คู่กับปุ่ม "โอนเหรียญเรียบร้อยแล้ว") */}
              {err && <div className="bs-alert bad" style={{ marginTop: 12 }}>{err}</div>}
              {/* 1 ธ.ค. ร้านถาม "ทำไมกดลงทะเบียนไม่ได้" → บอกทุกข้อที่ยังขาด (รวมจำนวนเหรียญ) ตัวแดง */}
              {info?.open && idOk && !busy && !checking && !ready && !idNotFound && !noBuy && (() => {
                const miss = [!regOnly && !(coins > 0) && 'ใส่จำนวนเหรียญ (หรือกดปุ่ม 1M / 5M …)',
                  !regOnly && coins > 0 && !minOk && 'จำนวนเหรียญถึงขั้นต่ำ',
                  !regOnly && minOk && !walletOk && `รับเงินเข้าทรูมันนี่ วอเล็ต ยอดต้องไม่ต่ำกว่า 100 บาท${game === 'royal' ? ' (Royal ขั้นต่ำ 2M)' : ''}`,
                  !fullOk && 'เลขบัญชีรับเงินเต็ม 10–15 หลัก',
                  ...kycErrors].filter(Boolean);
                return miss.length ? <div className="bs-alert bad" style={{ marginTop: 12 }}>⚠️ ยังขาด: {miss.join(' · ')}</div> : null;
              })()}
              <button type="button" className="bs-btn primary" style={{ marginTop: 14 }} disabled={!ready}
                onClick={() => (needKyc && needFields ? setReviewing(true) : submit())}>
                {busy ? 'กำลังส่ง...' : checking ? 'กำลังตรวจไอดี...' : needKyc ? (needFields ? 'ถัดไป: ตรวจทานข้อมูล' : '📝 ลงทะเบียนผู้ฝากขาย') : (nightMode ? `ยืนยัน (รับเงินรอบเช้า ${nightEnd} น.)` : 'ยืนยัน')}</button>
              <p className="bs-sub" style={{ marginTop: 10, textAlign: 'center' }}>{regOnly
                ? 'ลงทะเบียนครั้งแรก แล้วทักแชทร้านเพื่อยืนยัน · ยังไม่ต้องโอนเหรียญ'
                : 'กดยืนยัน → โอนเหรียญเข้าไอดีร้าน → กด "ส่งเหรียญเรียบร้อยแล้ว กดยืนยัน" · ร้านโอนเงินทดรองเข้าบัญชีที่ลงทะเบียนไว้เท่านั้น'}</p>
              </>)}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export default function App() {
  const [recentIds, setRecentIds] = useState(loadRecent);
  // เปิดเว็บมา: ใส่ไอดีล่าสุดของเกมเริ่มต้น (Royal) ให้เลย
  const [gameId, setGameId] = useState(() => (loadRecent().royal || [])[0] || '');
  const updateRecent = (fn) => setRecentIds((prev) => { const next = fn(prev); saveRecent(next); return next; });
  const rememberId = (g, id) => updateRecent((prev) => ({
    ...prev, [g]: [id, ...(prev[g] || []).filter((x) => x !== id)].slice(0, RECENT_MAX),
  }));
  const forgetId = (g, id) => {
    updateRecent((prev) => ({ ...prev, [g]: (prev[g] || []).filter((x) => x !== id) }));
    setGameId((cur) => (cur === id ? '' : cur));
  };
  // สลับเกม: ถ้าช่องว่าง หรือเป็นไอดีที่จำไว้ของเกมก่อน → เปลี่ยนเป็นไอดีล่าสุดของเกมใหม่ + ขยับยอดให้ถึงขั้นต่ำเกมใหม่
  const switchGame = (from, to) => {
    if (from === to) return;
    setGameId((cur) => (!cur || (recentIds[from] || []).includes(cur) ? (recentIds[to] || [])[0] || '' : cur));
    setCustomAmount((cur) => {
      const n = Number(cur);
      const minTo = minBaht(to);
      return Number.isFinite(n) && n > 0 && n < minTo ? String(minTo) : cur;
    });
  };
  const [method, setMethod] = useState('promptpay');
  const [customAmount, setCustomAmount] = useState('50');  // 18 พ.ย. ร้านสั่ง: เตรียมยอด 50 บาทไว้ให้  // 18 พ.ย.: เตรียมยอดขั้นต่ำไว้ให้ กดต่อได้เลย
  const [bankAcc, setBankAcc] = useState(() => {
    // 18 พ.ย.: จำบัญชี/ธนาคารที่ใช้ล่าสุด → ลูกค้าประจำไม่ต้องกรอกซ้ำ
    try { return JSON.parse(localStorage.getItem('bossstore_last_customer') || '{}').bankAcc || ''; } catch { return ''; }
  });
  const [bankCode, setBankCode] = useState(() => {
    try { return JSON.parse(localStorage.getItem('bossstore_last_customer') || '{}').bankCode || ''; } catch { return ''; }
  });
  const [bankTouched, setBankTouched] = useState(false);  // ลูกค้าลืมกรอก → ขอบแดงเตือน
  const [bankHistory, setBankHistory] = useState([]);  // 17 พ.ย. ร้านสั่ง: จำบัญชีที่เคยกรอก มากสุด 3 รายการ [{code, acc}]
  const bankInfo = BANKS.find((b) => b.code === bankCode);
  const bankLen = bankInfo ? bankInfo.len : 10;  // 'อื่นๆ' = 10–15
  const bankAccOk = bankInfo && (bankInfo.lens ? bankInfo.lens.includes(bankAcc.length) : bankInfo.len ? bankAcc.length === bankInfo.len : bankAcc.length >= 10 && bankAcc.length <= 15);

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('bossstore_banks') || '[]');
      if (Array.isArray(saved)) {
        // รูปแบบใหม่ "รหัส|เลข" · รูปแบบเก่า (เลขอย่างเดียว) = ยังไม่รู้ธนาคาร ให้ลูกค้าเลือกเอง
        setBankHistory(saved.map((x) => {
          const [c, a] = String(x).includes('|') ? String(x).split('|') : ['', String(x)];
          return { code: BANKS.some((b) => b.code === c) ? c : '', acc: a };
        }).filter((x) => /^\d{10,15}$/.test(x.acc)).slice(0, 3));
      }
    } catch { /* เพิกเฉย */ }
  }, []);

  const rememberBank = (code, value) => {
    const v = String(value || '').replace(/\D/g, '');
    if (!/^\d{10,15}$/.test(v)) return;
    const next = [{ code, acc: v }, ...bankHistory.filter((x) => x.acc !== v)].slice(0, 3);
    setBankHistory(next);
    try { localStorage.setItem('bossstore_banks', JSON.stringify(next.map((x) => `${x.code}|${x.acc}`))); } catch { /* เพิกเฉย */ }
  };
  // 24 พ.ย. ร้านสั่ง: ปุ่ม × ให้ลูกค้าลบบัญชีที่จำไว้ออกจากเครื่อง
  const forgetBank = (acc) => {
    const next = bankHistory.filter((x) => x.acc !== acc);
    setBankHistory(next);
    try { localStorage.setItem('bossstore_banks', JSON.stringify(next.map((x) => `${x.code}|${x.acc}`))); } catch { /* เพิกเฉย */ }
  };
  const [loading, setLoading] = useState(false);
  const [pending, setPending] = useState(loadPending);
  // 20 พ.ย. ร้านสั่ง: ลิงก์กู้ออเดอร์ ?order=รหัส (ร้านส่งให้ลูกค้าตอนขอสลิปยืนยัน 0.10 บาท)
  // ลูกค้าเปิดจากแชท/เบราว์เซอร์อื่นที่ไม่มีออเดอร์ค้างในเครื่อง → เปิดหน้าชำระเงินเดิม ไม่เด้งหน้าแรก
  useEffect(() => {
    let code = '';
    try { code = (new URLSearchParams(window.location.search).get('order') || '').toUpperCase(); } catch { return; }
    if (!/^[A-Z0-9]{6}$/.test(code)) return;
    const clearParam = () => {
      try { window.history.replaceState(null, '', window.location.pathname); } catch { /* ข้ามได้ */ }
    };
    const cur = loadPending();
    if (cur && cur.id === code) { clearParam(); return; }
    fetch(`/api/order-info?code=${encodeURIComponent(code)}`)
      .then((r) => r.json())
      .then((d) => {
        clearParam();
        if (d && d.found && d.id === code) {
          savePending(d);
          setPending(d);
        } else {
          alert('ไม่พบรายการนี้ หรือรายการหมดอายุแล้ว กรุณาทักแชทเพจ BOSS STORE');
        }
      })
      .catch(() => {});
  }, []);
  const [showPackages, setShowPackages] = useState(false);
  const [confirming, setConfirming] = useState(false);
  // 12 พ.ย.: ค้นไอดีในเกมก่อนจ่าย ให้ลูกค้าเห็นตัวละคร (กันกรอกไอดีผิด) { status: checking|found|not_found|skip, image }
  const [playerCheck, setPlayerCheck] = useState({ status: 'skip' });
  const [game, setGame] = useState('royal');
  // เกมที่ร้านเปิดรับ (ปิดชั่วคราวได้จากแผงควบคุมที่คอมร้าน) ถามทุก 60 วิ
  const [openGames, setOpenGames] = useState(() => Object.fromEntries(GAME_KEYS.map((k) => [k, true])));
  // ช่องทางจ่ายที่เปิดอยู่ (ร้านปิดปรับปรุงได้จากแผงควบคุม)
  const [openMethods, setOpenMethods] = useState(() => Object.fromEntries(METHODS.map((m) => [m.key, true])));
  // ติดต่อคอมร้านไม่ได้ (ไฟดับ/เน็ตหลุด) → ปิดรับเงินทั้งหมด กันลูกค้าจ่ายแล้วไม่ได้เหรียญ
  const [offline, setOffline] = useState(false);
  // โปรแถมเหรียญ (ร้านเปิดในแผงควบคุม) { on, bonus, min_baht, scope } หรือ null
  const [promo, setPromo] = useState(null);
  // ป้ายประกาศจากแผงควบคุม (24 พ.ย.) · ข้อความปิดปรับปรุงตามเวลาที่ตั้งไว้ใน api/_shop.js
  const [notice, setNotice] = useState('');
  const [sellOpen, setSellOpen] = useState(false); // 28 พ.ย.: ปุ่มขายเหรียญ (ร้านเปิดที่คอมร้าน)
  const [maintenance, setMaintenance] = useState(null);
  const [maintTimer, setMaintTimer] = useState(null); // 15 ธ.ค.: ปิดปรับปรุงชั่วคราวจากแผงควบคุมพร้อมเวลานับถอยหลัง
  const [maintNow, setMaintNow] = useState(() => Date.now());
  const reloadShopRef = useRef(null);
  // โหมดมืด/สว่าง (ร้านสั่ง 12 พ.ย.: เริ่มต้นโหมดมืด · จำค่าที่ลูกค้าเลือกไว้ในเครื่อง)
  const [theme, setTheme] = useState(() => {
    try {
      const q = new URLSearchParams(window.location.search).get('theme');
      if (q === 'light' || q === 'dark') return q;
      return localStorage.getItem('bossstore_theme2') === 'light' ? 'light' : 'dark';
    } catch { return 'dark'; }
  });
  useEffect(() => {
    document.documentElement.classList.toggle('theme-dark', theme === 'dark');
    try { localStorage.setItem('bossstore_theme2', theme); } catch { /* ข้ามได้ */ }
  }, [theme]);
  const toggleTheme = () => setTheme((t) => (t === 'light' ? 'dark' : 'light'));

  useEffect(() => {
    let stopped = false;
    const load = async () => {
      try {
        const d = await (await fetch('/api/shop-status')).json();
        if (stopped) return;
        if (d.games) setOpenGames((prev) => ({ ...prev, ...d.games }));
        if (d.methods) setOpenMethods((prev) => ({ ...prev, ...d.methods }));
        setOffline(!!d.offline);
        setPromo(d.promo && (d.promo.royal || d.promo.siam) ? d.promo : null); // { royal, siam } เฉพาะเกมที่เปิดโปร
        setNotice(typeof d.notice === 'string' ? d.notice : '');
        setMaintenance(d.maintenance || null);
        setMaintTimer(d.maint && (d.maint.untilIso || d.maint.until) ? d.maint : null);
        setSellOpen(d.sell === true);
      } catch {}
    };
    reloadShopRef.current = load;
    load();
    const timer = setInterval(load, 30000);
    return () => { stopped = true; clearInterval(timer); };
  }, []);

  const maintUntilMs = maintTimer ? (maintTimer.untilIso ? Date.parse(maintTimer.untilIso) : Number(maintTimer.until || 0) * 1000) : NaN;
  const maintLeftSec = Number.isFinite(maintUntilMs) ? Math.max(0, Math.ceil((maintUntilMs - maintNow) / 1000)) : 0;
  const maintActive = !offline && !!maintTimer && maintLeftSec > 0;
  useEffect(() => {
    if (!maintTimer) return undefined;
    setMaintNow(Date.now());
    const t = setInterval(() => setMaintNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [maintTimer]);
  useEffect(() => {
    // ครบเวลานับถอยหลัง → ถามสถานะร้านใหม่ทันทีให้เปิดรับออเดอร์อัตโนมัติ
    if (maintTimer && maintLeftSec === 0 && reloadShopRef.current) {
      const t = setTimeout(() => { reloadShopRef.current && reloadShopRef.current(); }, 1500);
      return () => clearTimeout(t);
    }
    return undefined;
  }, [maintTimer, maintLeftSec]);

  // เกมที่เลือกอยู่ถูกปิด → สลับไปเกมที่เปิดอยู่ให้เอง
  useEffect(() => {
    if (!openGames[game]) {
      const next = GAME_KEYS.find((k) => openGames[k]);
      if (next) setGame(next);
    }
  }, [openGames, game]);

  // ช่องทางที่เลือกอยู่ถูกปิด → สลับไปช่องทางที่เปิดอยู่ให้เอง
  useEffect(() => {
    if (!openMethods[method]) {
      const next = METHODS.find((m) => openMethods[m.key]);
      if (next) setMethod(next.key);
    }
  }, [openMethods, method]);

  const gameOpen = !!openGames[game];
  const methodOpen = !!openMethods[method];
  const gameInfo = GAMES[game];
  // 9 พ.ย.: ลูกค้าเลือก Siam แต่ใส่ไอดี Royal (8 หลัก) → จ่ายแล้วส่งไม่ได้ ไอดี Siam ที่ขายมาทั้งหมดมี 7 หลัก
  const wrongGameHint = game === 'siam' && gameId.length >= 8;
  const MIN_BAHT = minBaht(game);
  const PACKAGES = gameInfo.packages;
  const baht = Number(customAmount);
  const chipsAmount = chipsFor(baht, game);

  // ค้นไอดีในเกม (Royal) ใช้ร่วมกันระหว่าง "ค้นล่วงหน้า" กับป๊อปอัปยืนยัน: ไอดีเดียวกันค้นครั้งเดียว
  const lookups = useRef(new Map());
  const lookupPlayer = (g, id) => {
    const key = `${g}:${id}`;
    if (!lookups.current.has(key)) {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 45000);
      const p = fetch(`/api/check-id?game=${g}&id=${encodeURIComponent(id)}`, { signal: ctrl.signal })
        .then((r) => r.json())
        .catch(() => ({ status: 'unknown' }))
        .finally(() => clearTimeout(timer));
      lookups.current.set(key, p);
      // ผลไม่แน่นอน (ร้านไม่ว่าง/ถามไม่ได้) → ไม่จำ ให้ลองใหม่ได้
      p.then((d) => { if (!['found', 'not_found', 'low_vip'].includes(d.status)) lookups.current.delete(key); });
    }
    return lookups.current.get(key);
  };

  // 12 พ.ย. ค้นล่วงหน้า: ลูกค้าหยุดพิมพ์ไอดี ~1 วิ → เริ่มค้นเลย (ระหว่างกรอกยอดเงิน) กด "สร้าง QR" แล้วชื่อขึ้นทันที
  // ดีไซน์ใหม่: โชว์ผลในช่องไอดีด้วย (✓ ตรวจแล้ว / ไม่พบในเกม)
  const [idCheck, setIdCheck] = useState({ key: '', status: '' });
  useEffect(() => {
    if (!CHECK_ID_GAMES.includes(game) || !/^\d{6,12}$/.test(gameId)) return undefined;
    const key = `${game}:${gameId}`;
    let alive = true;
    const t = setTimeout(() => {
      setIdCheck({ key, status: 'checking' });
      lookupPlayer(game, gameId).then((d) => {
        if (alive) {
          setIdCheck({
            key, status: d.status, vip: d.vip, vipMin: d.vip_min,
            isNewCustomer: d.is_new_customer === true,
            nightMode: d.night_mode === true,
            approveResumeAt: d.approve_resume_at || null,
            nightStart: d.night_start || '03:00',
            nightEnd: d.night_end || '09:00',
          });
        }
      });
    }, 1000);
    return () => { alive = false; clearTimeout(t); };
  }, [game, gameId]);
  const idMatched = idCheck.key === `${game}:${gameId}`;
  const idState = idMatched ? idCheck.status : '';
  const showNewNightBanner = idMatched && idCheck.nightMode === true && idCheck.isNewCustomer === true
    && idState !== 'not_found' && idState !== 'low_vip';
  const nightStartBuy = idCheck.nightStart || '03:00';
  const nightEndBuy = idCheck.nightEnd || '09:00';
  // 28 พ.ย. ร้านสั่ง: Royal ปรับใหม่ VIP5 ขึ้นไปถึงซื้อขายเหรียญได้ → VIP ต่ำ บล็อก (อ่านเลขไม่ออก = ผ่าน)
  const lowVipText = (vip, need) => `ไอดีนี้ VIP ${vip ?? '-'} · เกม Royal ต้อง VIP ${need || 5} ขึ้นไปจึงจะรับเหรียญได้`;

  // เปิดป๊อปอัปยืนยัน → ใช้ผลค้น (ที่ค้นล่วงหน้าไว้/กำลังค้นอยู่) ถามไม่ได้/ช้า → skip = ไปต่อได้เหมือนเดิม
  useEffect(() => {
    if (!confirming || !CHECK_ID_GAMES.includes(game)) {
      setPlayerCheck({ status: 'skip' });
      return undefined;
    }
    let alive = true;
    let timer;
    const key = `${game}:${gameId}`;
    setPlayerCheck({ status: 'checking' });
    // 21 พ.ย. ร้านแจ้ง "บางทีรูปไม่ขึ้น": ร้านไม่ว่าง/ถามไม่ได้ → ลองใหม่อีก 2 ครั้ง (ห่าง 3 วิ) ก่อนยอมข้าม
    const attempt = (left) => lookupPlayer(game, gameId).then((d) => {
      if (!alive) return;
      if (typeof d.is_new_customer === 'boolean' || typeof d.night_mode === 'boolean') {
        setIdCheck((prev) => ({
          ...(prev.key === key ? prev : {}),
          key,
          status: d.status,
          vip: d.vip,
          vipMin: d.vip_min,
          isNewCustomer: d.is_new_customer === true,
          nightMode: d.night_mode === true,
          approveResumeAt: d.approve_resume_at || null,
          nightStart: d.night_start || '03:00',
          nightEnd: d.night_end || '09:00',
        }));
      }
      if (d.status === 'found' && d.image) setPlayerCheck({ status: 'found', image: d.image });
      else if (d.status === 'not_found') setPlayerCheck({ status: 'not_found' });
      else if (d.status === 'low_vip') setPlayerCheck({ status: 'low_vip', image: d.image, vip: d.vip, vipMin: d.vip_min });
      else if (left > 0 && ['busy', 'unknown'].includes(d.status)) timer = setTimeout(() => attempt(left - 1), 3000);
      else setPlayerCheck({ status: 'skip' });
    });
    attempt(2);
    return () => { alive = false; clearTimeout(timer); };
  }, [confirming, game, gameId]);

  // กดชำระ → ตรวจข้อมูล → ป๊อปอัปให้ลูกค้ายืนยันไอดีก่อน
  const handleCheckout = (e) => {
    e.preventDefault();

    if (!gameOpen) {
      alert(`ขออภัย ${gameInfo.name} ปิดรับออเดอร์ชั่วคราว`);
      return;
    }
    if (!methodOpen) {
      alert('ขออภัย ช่องทางชำระเงินปิดปรับปรุงชั่วคราว');
      return;
    }
    if (!/^\d{4,12}$/.test(gameId)) {
      alert('กรุณากรอกไอดีเกมเป็นตัวเลขให้ถูกต้อง');
      return;
    }

    if (!Number.isInteger(baht) || baht < MIN_BAHT || baht > MAX_BAHT) {
      alert(`กรุณาระบุจำนวนเงินเป็นจำนวนเต็ม ${MIN_BAHT}–${MAX_BAHT.toLocaleString()} บาท`);
      return;
    }

    setConfirming(true);
  };

  // ยืนยันไอดีแล้ว → สร้าง QR PromptPay / ลิงก์ TrueMoney แล้วแสดงบนหน้านี้เลย
  const createPayment = async () => {
    if (method !== 'truemoney' && !bankAccOk) {
      setBankTouched(true);  // ขอบแดง + ข้อความเตือนใต้ช่อง
      return;
    }
    if (method !== 'truemoney') rememberBank(bankCode, bankAcc);  // เก็บประวัติไว้เลือกครั้งหน้า
    setConfirming(false);
    setLoading(true);

    try {
      const response = await fetch(method === 'truemoney' ? '/api/create-truemoney' : '/api/create-promptpay', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ gameId, amount: baht, game, bank: method === 'truemoney' ? '' : bankAcc,
          bankCode: method === 'truemoney' || bankCode === 'other' ? '' : bankCode, lang: currentLang() })
      });

      const data = await response.json();

      if (data.id && (data.qrData || data.url)) {
        rememberId(game, gameId);
        try { localStorage.setItem('bossstore_last_customer', JSON.stringify({ game, gameId, bankCode, bankAcc })); } catch { /* เพิกเฉย */ }
        savePending(data);
        setPending(data);
      } else {
        if (data.offline) setOffline(true);
        if (data.maint) setMaintTimer(data.maint);
        if (data.closed) setOpenGames((prev) => ({ ...prev, [data.closed]: false }));
        if (data.closedMethod) setOpenMethods((prev) => ({ ...prev, [data.closedMethod]: false }));
        alert('เกิดข้อผิดพลาด: ' + (data.error || 'ไม่สามารถสร้างรายการชำระเงินได้'));
      }
    } catch (err) {
      console.error('Checkout error:', err);
      alert('ไม่สามารถเชื่อมต่อกับระบบชำระเงินได้');
    }
    setLoading(false);
  };

  const done = () => {
    // 18 พ.ย. ร้านสั่ง: กด "ตกลง" ในป๊อปอัปสำเร็จ → กลับหน้าแรกสุด (ล้างฟอร์ม/ไอดี/ธนาคาร)
    savePending(null);
    setPending(null);
    setCustomAmount('');
    setGameId('');
    setPlayerCheck({ status: 'idle' });
    setConfirming(false);
    setBankAcc('');
    setBankCode('');
    setBankTouched(false);
    try { window.scrollTo({ top: 0, behavior: 'auto' }); } catch { /* เพิกเฉย */ }
  };
  const shell = (children, caption) => (
    <div className="bs-page">
      <style>{STYLE_CSS}</style>
      <div className="bs-wrap">
        {caption && <p className="bs-cap">{caption}</p>}
        <div className="bs-card">
          <Header theme={theme} onToggle={toggleTheme} />
          {children}
        </div>
      </div>
    </div>
  );

  if (pending) {
    return shell(
      pending.method === 'truemoney' ? (
        <TrueMoneyCard pending={pending} onDone={done} onCancel={() => setPending(null)} />
      ) : pending.method === 'promptpay_bank' ? (
        <BankPromptPayCard pending={pending} onDone={done} onCancel={() => setPending(null)} />
      ) : (
        <PaymentCard pending={pending} onDone={done} onCancel={() => setPending(null)} />
      ),
    );
  }

  // 3 ธ.ค.: แพ็กลัดมี 110฿ (1M/100M ยอดฮิต) + โชว์จำนวนเหรียญย่อใต้ราคา
  const presets = [MIN_BAHT, 50, 110, 300, 500];
  const shortChips = (chips, g) => {
    if (!chips) return '';
    if (g === 'siam' || chips >= 1_000_000) {
      const m = chips / 1_000_000;
      return `${Number.isInteger(m) ? m.toLocaleString() : Number(m.toFixed(2))}M`;
    }
    if (chips >= 1000) return `${Math.round(chips / 1000)}K`;
    return String(chips);
  };
  const methodSub = { promptpay: t('ppSub'), truemoney: t('tmnSub') };

  return shell(
    <>
      {/* ป๊อปอัปเตือนให้ตรวจไอดีก่อนชำระเงิน */}
      {confirming && (
        <div className="bs-modal" role="dialog" aria-modal="true" aria-labelledby="confirm-title" onClick={() => setConfirming(false)}>
          <div className="bs-card" onClick={(e) => e.stopPropagation()}>
            <h2 id="confirm-title" className="bs-h2">{t('confirmTitle')}</h2>
            <p className="bs-sub" style={{ marginTop: 4 }}>{t('confirmWarn')}</p>

            <div className="bs-qrbox" style={{ marginTop: 14, textAlign: 'center', background: 'var(--card2)' }}>
              <div className="bs-muted" style={{ fontSize: 12 }}>ไอดีผู้เล่น {gameInfo.name}</div>
              <div className="bs-idbig" style={{ marginTop: 4 }}>{gameId}</div>
            </div>

            {playerCheck.status === 'checking' && (
              <div className="bs-alert info" style={{ marginTop: 10, display: 'flex', gap: 8 }} role="status">
                <Loader2 className="w-5 h-5 bs-spin shrink-0" /> กำลังค้นหาไอดีนี้ในเกม (อาจใช้เวลาสักครู่)...
              </div>
            )}
            {playerCheck.status === 'found' && (
              <div className="bs-alert good" style={{ marginTop: 10 }}>
                <b>✓ {t('found')}</b>
                <img src={playerCheck.image} alt={`ตัวละครในเกม ไอดี ${gameId}`} className="mx-auto w-full max-w-[300px] rounded-lg" style={{ marginTop: 8 }} />
                <div className="bs-muted" style={{ fontSize: 12, marginTop: 6 }}>{t('foundHint')}</div>
              </div>
            )}
            {playerCheck.status === 'not_found' && (
              <div className="bs-alert bad" style={{ marginTop: 10 }}>
                <b>✗ ไม่พบไอดี {gameId} ในเกม {gameInfo.name}</b>
                <div style={{ fontSize: 12.5, marginTop: 4 }}>
                  ตัวเลขอาจขาด เกิน หรือสลับกัน กด "แก้ไขไอดี" แล้วคัดลอกไอดีจากหน้าโปรไฟล์ในเกมมาวางอีกครั้ง
                </div>
              </div>
            )}
            {playerCheck.status === 'low_vip' && (
              <div className="bs-alert bad" style={{ marginTop: 10 }}>
                <b>✗ {lowVipText(playerCheck.vip, playerCheck.vipMin)}</b>
                {playerCheck.image && (
                  <img src={playerCheck.image} alt={`ตัวละครในเกม ไอดี ${gameId}`} className="mx-auto w-full max-w-[300px] rounded-lg" style={{ marginTop: 8 }} />
                )}
                <div style={{ fontSize: 12.5, marginTop: 6 }}>
                  เลข VIP อยู่บนดาวมุมรูปโปรไฟล์ อัป VIP ในเกมให้ถึง {playerCheck.vipMin || 5} แล้วกลับมาเติมใหม่ หรือกด "แก้ไขไอดี" เพื่อใช้ไอดีอื่น
                </div>
              </div>
            )}
            {wrongGameHint && (
              <div className="bs-alert bad" style={{ marginTop: 10 }}>
                <b>⚠️ เลือกเกม Siam แต่ไอดีมี {gameId.length} หลัก</b>
                <div style={{ fontSize: 12.5, marginTop: 4 }}>
                  ไอดี Siam ปกติมี 7 หลัก ไอดีนี้น่าจะเป็นของ <b>Royal</b> ถ้าจ่ายผิดเกม ระบบส่งเหรียญไม่ได้ กด "แก้ไขไอดี" แล้วเลือกเกมให้ถูก
                </div>
              </div>
            )}

            <div className="bs-row" style={{ marginTop: 12, justifyContent: 'center', flexWrap: 'wrap', gap: '4px 10px' }}>
              <span>{gameInfo.name}</span>·<span><b className="bs-ink">{baht.toLocaleString()} บาท</b></span>·
              <span className="bs-gold" style={{ fontWeight: 700 }}>{formatChips(chipsAmount, game)} เหรียญ</span>·
              <span>{method === 'truemoney' ? 'TrueMoney' : 'พร้อมเพย์'}</span>
            </div>

            {method !== 'truemoney' && (
              <div style={{ marginTop: 12 }}>
                {/* ร้านสั่ง 18 พ.ย.: เตือนตั้งแต่ก่อนสร้าง QR ว่าต้องเป็นบัญชีตัวเอง (กันโกงสามเส้า) */}
                <div className="bs-alert warn" style={{ fontSize: 13, fontWeight: 700, padding: '8px 12px', marginBottom: 10 }}>
                  {t('bankOwn')}
                </div>
                {bankHistory.length > 0 && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
                    {bankHistory.map((v) => {
                      const on = bankAcc === v.acc && bankCode === v.code;
                      const b = BANKS.find((x) => x.code === v.code);
                      const shown = `${b && b.code !== 'other' ? `${b.name} ` : ''}${v.acc.replace(/^(\d{3})(\d{3})(\d{4})$/, '$1-$2-$3')}`;
                      return (
                        <span
                          key={v.acc}
                          style={{
                            display: 'inline-flex', alignItems: 'center',
                            border: `1.5px solid ${on ? 'var(--ink)' : 'var(--line)'}`,
                            background: on ? 'var(--card)' : 'var(--card2)',
                            color: 'var(--ink)', borderRadius: 999,
                          }}
                        >
                          <button
                            type="button"
                            onClick={() => { setBankAcc(v.acc); if (v.code) setBankCode(v.code); setBankTouched(true); }}
                            style={{
                              background: 'none', border: 0, color: 'inherit', padding: '5px 4px 5px 6px',
                              fontSize: 12.5, fontWeight: 700, letterSpacing: .4, cursor: 'pointer',
                              display: 'inline-flex', alignItems: 'center', gap: 6,
                            }}
                          >
                            <BankLogo bank={b} size={22} /> {shown}
                          </button>
                          <button
                            type="button"
                            aria-label={`ลบบัญชี ${shown} ออกจากประวัติ`}
                            onClick={() => forgetBank(v.acc)}
                            style={{
                              background: 'none', border: 0, color: 'inherit', cursor: 'pointer',
                              font: '400 16px/1 sans-serif', padding: '5px 10px 6px 5px', opacity: .6,
                            }}
                          >
                            ×
                          </button>
                        </span>
                      );
                    })}
                  </div>
                )}

                {/* 19 พ.ย. ร้านสั่ง: เปลี่ยนปุ่มธนาคาร 9 ปุ่ม → dropdown ช่องเดียว ประหยัดพื้นที่ */}
  <div style={{ marginTop: 12 }}>
    <label htmlFor="bankCode" style={{ fontSize: 14, fontWeight: 800, display: 'block', marginBottom: 6, color: 'var(--ink)' }}>
      {t('bankPick')} <span style={{ color: 'var(--red)' }}>*</span>
    </label>
    <BankPicker
      value={bankCode}
      onPick={(c) => {
        setBankCode(c);
        const b = BANKS.find((x) => x.code === c);
        if (b && b.len) setBankAcc((a) => a.slice(0, b.len));
        setBankTouched(true);
      }}
      onBlur={() => setBankTouched(true)}
      invalid={bankTouched && !bankCode}
      placeholder={t('bankPickPlaceholder')}
      otherLabel={t('bankOther')}
    />
  </div>

  <label htmlFor="bankAcc" style={{ fontSize: 14, fontWeight: 800, display: 'block', margin: '12px 0 6px', color: 'var(--ink)' }}>
                  {t('bankLabel')} <span style={{ color: 'var(--red)' }}>* {bankInfo?.lens ? t('digit1014') : bankInfo && !bankInfo.len ? t('digitAny') : t(bankLen === 12 ? 'digit12' : 'digit10')}</span>
                </label>
                <input
                  id="bankAcc"
                  type="tel"
                  inputMode="numeric"
                  maxLength={bankInfo && bankInfo.len ? bankInfo.len : 15}
                  value={bankAcc}
                  onChange={(e) => { setBankAcc(e.target.value.replace(/\D/g, '').slice(0, bankInfo && bankInfo.len ? bankInfo.len : 15)); setBankTouched(true); }}
                  onBlur={() => setBankTouched(true)}
                  placeholder={bankInfo?.lens ? 'กรอก 10 หรือ 14 หลัก' : bankLen === 12 ? 'กรอก 12 หลัก เช่น 020012345678' : 'กรอก 10 หลัก เช่น 1234567890'}
                  aria-invalid={bankTouched && !bankAccOk}
                  style={{
                    width: '100%', padding: '13px 14px', borderRadius: 14,
                    border: `2px solid ${bankTouched && !bankAccOk ? 'var(--red)' : 'var(--line)'}`,
                    background: bankTouched && !bankAccOk ? 'var(--bad-bg)' : 'var(--card2)',
                    color: 'var(--ink)', fontSize: 17, letterSpacing: 1.2, fontWeight: 700,
                    boxShadow: bankTouched && !bankAccOk ? '0 0 0 3px rgba(220,38,38,.15)' : 'none',
                    outline: 'none',
                  }}
                />

                {bankTouched && !bankCode ? (
                  <div style={{ fontSize: 12.5, marginTop: 6, color: 'var(--red)', fontWeight: 700 }}>
                    ⚠️ {t('bankPickErr')}
                  </div>
                ) : bankTouched && !bankAccOk ? (
                  <div style={{ fontSize: 12.5, marginTop: 6, color: 'var(--red)', fontWeight: 700 }}>
                    ⚠️ {bankInfo?.lens ? t('bankErr1014') : bankInfo && !bankInfo.len ? t('bankErrAny') : t(bankLen === 12 ? 'bankErr12' : 'bankErr')}
                  </div>
                ) : /^0[689]\d{8}$/.test(bankAcc) ? (
                  // ลูกค้ามักใส่เบอร์พร้อมเพย์ → เลขท้ายไม่ตรงสลิป โดนกัก · เตือนแต่ไม่บล็อก (บางบัญชีขึ้นต้นแบบนี้ได้)
                  <div style={{ fontSize: 12.5, marginTop: 6, color: 'var(--warn, #d97706)', fontWeight: 700 }}>
                    ⚠️ {t('bankPhone')}
                  </div>
                ) : (
                  <div className="bs-muted" style={{ fontSize: 11.5, marginTop: 5 }}>
                    {t('bankHint')}
                  </div>
                )}
              </div>
            )}

            {showNewNightBanner && (
              <div style={{
                marginTop: 12, padding: '8px 12px', borderRadius: 10,
                border: '1.5px solid #f59e0b', background: 'rgba(245,158,11,.14)',
                color: 'var(--ink)', fontSize: 12.5, lineHeight: 1.45,
              }}>
                🌙 <b>ลูกค้าใหม่ช่วง {nightStartBuy} – {nightEndBuy} น.</b> จะได้รับอนุมัติตอน <b>{nightEndBuy} น.</b> (ครั้งต่อไปเข้าออโต้ทันที 24 ชม.)
              </div>
            )}

            <div style={{ marginTop: 16, display: 'grid', gap: 8 }}>
              {['not_found', 'low_vip'].includes(playerCheck.status) ? (
                <button type="button" onClick={() => setConfirming(false)} autoFocus className="bs-btn primary">{t('edit')}</button>
              ) : (
                <>
                  <button type="button" onClick={createPayment} disabled={playerCheck.status === 'checking'} autoFocus className="bs-btn primary">
                    {playerCheck.status === 'checking' ? t('checking')
                      : playerCheck.status === 'found' ? t('contFound') : t('cont')}
                  </button>
                  <button type="button" onClick={() => setConfirming(false)} className="bs-btn ghost">แก้ไขไอดี</button>
                </>
              )}
              {playerCheck.status === 'not_found' && (
                <button type="button" onClick={createPayment} className="bs-link muted" style={{ fontSize: 12 }}>
                  ฉันมั่นใจว่าไอดีถูกต้อง ดำเนินการต่อ
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      <ModeTabs active="buy" sellOpen={sellOpen && !offline} />
      <div className="bs-titlerow">
        <h1 className="bs-h1">{t('h1a')}<br />{t('h1b')}</h1>
        {/* เตือนโกงสามเส้า (ร้านขอ 12 พ.ย. ย้ายมาที่ว่างขวาบน · ใจความเดิม 8 พ.ย.) */}
        <div className="bs-scam" role="note">
          <span aria-hidden="true">⚠️</span>
          <b>{t('scam')}</b>
        </div>
      </div>
      <p className="bs-sub">{t('sub')}</p>

      <form onSubmit={handleCheckout} style={{ marginTop: 18, display: 'grid', gap: 18 }}>
        {/* 15 ธ.ค. ร้านสั่ง: ปิดปรับปรุงชั่วคราวจากแผงควบคุม ขึ้นการ์ดนับถอยหลังเด่นด้านบนสุด */}
        {maintActive && <MaintenanceCountdownCard maint={maintTimer} leftSec={maintLeftSec} />}

        {/* เลือกเกม */}
        <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="เลือกเกม">
          {GAME_KEYS.map((key) => {
            const on = game === key;
            const open = openGames[key];
            return (
              <button key={key} type="button" role="radio" aria-checked={on && open} disabled={!open}
                      onClick={() => { switchGame(game, key); setGame(key); setShowPackages(false); }} className="bs-opt">
                {on && open && <span className="bs-tag">{t('selected')}</span>}
                <b><span className="bs-gdot" style={{ background: key === 'siam' ? 'var(--siam)' : 'var(--royal)' }} />{GAMES[key].short}</b>
                <span className="s" style={!open ? { color: 'var(--warn)' } : undefined}>
                  {open ? `${t('startFrom')} ${minBaht(key)} ${t('baht')}` : t('closedNow')}
                </span>
              </button>
            );
          })}
        </div>

        {/* 29 พ.ย. ร้านสั่ง: เอาการ์ด "มีเหรียญเหลือ? ฝากขาย" ออก ใช้แท็บ เติมเหรียญ | ฝากขาย ด้านบนแทน */}

        {/* ป้ายประกาศ (เปิดจากแผงควบคุม) / ข้อความปิดปรับปรุง */}
        {(maintenance || (notice && !offline)) && (
          <div className="bs-promo" role="note">
            <span className="ic" aria-hidden="true">{maintenance ? '🛠️' : '📢'}</span>
            <div><b>{maintenance || notice.replace(/^📢\s*/, '')}</b></div>
          </div>
        )}

        {/* โปรแถม แยกต่อเกม (ร้านสั่ง 13 พ.ย.) — ขึ้นเฉพาะเกมที่ร้านเปิดโปร */}
        {(() => {
          const p = promo && promo[game];
          if (!p || !(p.bonus > 0) || offline) return null;
          return (
            <div className="bs-promo" role="note">
              <span className="ic" aria-hidden="true">🎁</span>
              <div>
                <b>โปรโมชั่น! แถมฟรี {formatChips(p.bonus, game)} เหรียญ</b>
                <span>
                  {p.scope === 'new' ? 'ไอดีที่ยังไม่เคยเติมกับร้าน' : 'ทุกไอดี'} รับได้ไอดีละ 1 ครั้ง
                  {p.min_baht > minBaht(game) ? ` · เติมขั้นต่ำ ${p.min_baht} บาท` : ''} · ส่งรวมไปพร้อมเหรียญที่ซื้อ
                </span>
              </div>
            </div>
          );
        })()}

        {/* ไอดีเกม */}
        <div>
          <label htmlFor="gameid" className="bs-label">{t('id')} {gameInfo.short}<small>{t('digitsHint')}</small></label>
          <div style={{ position: 'relative' }}>
            <input
              id="gameid" type="text" inputMode="numeric" maxLength={12} value={gameId}
              onChange={(e) => setGameId(e.target.value.replace(/\D/g, ''))}
              placeholder={t('idPlaceholder')} className="bs-input" style={{ paddingRight: 110 }} required
            />
            {idState === 'checking' && <span className="bs-check bs-muted">{t('idChecking')}</span>}
            {idState === 'found' && <span className="bs-check" style={{ color: 'var(--good)' }}>{t('idFound')}</span>}
            {idState === 'not_found' && <span className="bs-check" style={{ color: 'var(--bad)' }}>{t('idNotFound')}</span>}
            {idState === 'low_vip' && <span className="bs-check" style={{ color: 'var(--bad)' }}>✗ VIP {idCheck.vip ?? '-'}</span>}
          </div>
          {(recentIds[game] || []).length > 0 && (
            <div className="bs-recent">
              <span className="lbl">{t('recentIds')}</span>
              {(recentIds[game] || []).map((id) => (
                <span key={id} className={'chip' + (id === gameId ? ' on' : '')}>
                  <button type="button" className="id" onClick={() => setGameId(id)}>{id}</button>
                  <button type="button" className="x" aria-label={`ลบไอดี ${id} ออกจากประวัติ`} onClick={() => forgetId(game, id)}>×</button>
                </span>
              ))}
            </div>
          )}
          {idState === 'not_found' && (
            <p style={{ marginTop: 6, fontSize: 12.5, color: 'var(--bad)' }}>ไม่พบไอดีนี้ในเกม {gameInfo.short} ตรวจตัวเลขอีกครั้ง</p>
          )}
          {idState === 'low_vip' && (
            <p style={{ marginTop: 6, fontSize: 12.5, color: 'var(--bad)', fontWeight: 700 }}>{lowVipText(idCheck.vip, idCheck.vipMin)}</p>
          )}
          {wrongGameHint && (
            <p style={{ marginTop: 6, fontSize: 12.5, color: 'var(--warn)' }}>
              ⚠️ ไอดี Siam ปกติมี 7 หลัก ไอดีนี้มี {gameId.length} หลัก อาจเป็นไอดี <b>Royal</b> ตรวจสอบเกมที่เลือกอีกครั้ง
            </p>
          )}
        </div>

        {/* ยอดเงิน */}
        <div>
          <div className="bs-amount">
            <div className="top"><label htmlFor="amount">{t('amountTitle')}</label><span>{t('amountCustom')} ({MIN_BAHT}–{MAX_BAHT.toLocaleString()}฿)</span></div>
            <input
              id="amount" type="number" inputMode="numeric" value={customAmount}
              onChange={(e) => setCustomAmount(e.target.value)} placeholder={t('amountPlaceholder')}
              required min={MIN_BAHT} max={MAX_BAHT} step="1" aria-describedby="amount-coins"
            />
            <div className="unit">{t('baht')}</div>
            {(() => {
              const p = !offline && promo && promo[game] && promo[game].bonus > 0 ? promo[game] : null;
              const getBonus = !!(p && chipsAmount && baht >= (p.min_baht || MIN_BAHT));
              const note = chipsAmount ? rateNote(baht, game) : '';
              return (
                <div className="coins" id="amount-coins">
                  <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '4px 8px' }}>
                    <span>{chipsAmount ? `${formatChips(chipsAmount, game)} ${t('coins')}` : `${t('minPrefix')} ${MIN_BAHT} ${t('baht')}`}</span>
                    {getBonus && <span className="bs-promo-tag">+ แถมฟรี {formatChips(p.bonus, game)}*</span>}
                  </div>
                  {getBonus && (
                    <div className="note" style={{ color: '#9ee6be' }}>
                      *{p.scope === 'new' ? 'สำหรับไอดีที่ยังไม่เคยเติมกับร้าน' : 'สำหรับไอดีที่ยังไม่เคยรับโปรแถม'} (1 ครั้ง/ไอดี)
                    </div>
                  )}
                  {note && note !== 'ราคาตรงแพ็กเกจ' ? <div className="note">{note}</div> : null}
                </div>
              );
            })()}
            <div className="bs-chips">
              {presets.map((v) => {
                const sc = shortChips(chipsFor(v, game), game);
                return (
                  <button key={v} type="button" className={`bs-chipbtn${v === 110 ? ' best' : ''}`} aria-pressed={baht === v} onClick={() => setCustomAmount(String(v))}>
                    <span>{v}฿</span>
                    {sc && <small>{sc}</small>}
                  </button>
                );
              })}
            </div>
          </div>
          <button type="button" onClick={() => setShowPackages((v) => !v)} className="bs-link muted"
                  style={{ marginTop: 10, display: 'flex', alignItems: 'center', gap: 4 }} aria-expanded={showPackages}>
            {t('viewAllPkgs')} {gameInfo.short} {t('allSuffix')} ({PACKAGES.length} {t('packsUnit')})
            <ChevronDown className={`w-4 h-4 transition-transform ${showPackages ? 'rotate-180' : ''}`} />
          </button>
          {showPackages && (
            <div className="bs-pkg">
              {PACKAGES.map((p) => (
                <button key={p.baht} type="button" aria-pressed={p.baht === baht}
                        onClick={() => { setCustomAmount(String(p.baht)); setShowPackages(false); }}>
                  <span>{formatChips(p.chips, game)}</span><b>{p.baht}฿</b>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* ช่องทางชำระเงิน */}
        <div className="bs-methods" role="radiogroup" aria-label={t('method')}>
          {METHODS.map((m) => {
            const open = openMethods[m.key];
            const on = method === m.key && open;
            return (
              <button key={m.key} type="button" role="radio" aria-checked={on} disabled={!open}
                      onClick={() => setMethod(m.key)} className={`bs-method ${m.key === 'promptpay' ? 'pp' : ''}`}>
                <span className="bs-radio" aria-hidden="true" />
                <span>
                  <b>{m.key === 'promptpay' ? t('pp') : t('tmn')}</b>
                  <span className="s" style={!open ? { color: 'var(--warn)' } : undefined}>
                    {open ? methodSub[m.key] : t('methodPaused')}
                  </span>
                </span>
                {m.key === 'promptpay' && open && <span className="bs-badge">{t('fastest')}</span>}
              </button>
            );
          })}
        </div>

        {maintActive ? (
          <div className="bs-alert warn" style={{ textAlign: 'center' }}>
            🛠️ {maintTimer.text || 'ร้านกำลังปิดปรับปรุงระบบชั่วคราว'} · เปิดในอีก{' '}
            <b>{`${String(Math.floor(maintLeftSec / 3600)).padStart(2, '0')}:${String(Math.floor((maintLeftSec % 3600) / 60)).padStart(2, '0')}:${String(maintLeftSec % 60).padStart(2, '0')}`}</b>
          </div>
        ) : offline ? (
          <div className="bs-alert warn" style={{ textAlign: 'center' }}>
            {maintenance || 'ขออภัย ระบบเติมเหรียญปิดชั่วคราว (กำลังแก้ไข) กรุณาลองใหม่ภายหลัง ยังไม่มีการเรียกเก็บเงิน'}
          </div>
        ) : !gameOpen ? (
          <div className="bs-alert warn" style={{ textAlign: 'center' }}>ขออภัย ตอนนี้ปิดรับออเดอร์ทุกเกมชั่วคราว</div>
        ) : !methodOpen && (
          <div className="bs-alert warn" style={{ textAlign: 'center' }}>ขออภัย ช่องทางชำระเงินปิดปรับปรุงชั่วคราว กรุณาลองใหม่ภายหลัง</div>
        )}

        {showNewNightBanner && !maintActive && !offline && gameOpen && methodOpen && (
          <NewCustomerNightBanner start={nightStartBuy} end={nightEndBuy} />
        )}

        <button type="submit" disabled={loading || maintActive || offline || !gameOpen || !methodOpen}
                className={`bs-btn primary ${method === 'promptpay' ? 'pp' : ''}`}>
          {maintActive
            ? `🛠️ ปิดปรับปรุงชั่วคราว (${String(Math.floor(maintLeftSec / 3600)).padStart(2, '0')}:${String(Math.floor((maintLeftSec % 3600) / 60)).padStart(2, '0')}:${String(maintLeftSec % 60).padStart(2, '0')})`
            : loading
              ? (method === 'truemoney' ? t('creatingLink') : t('creatingQr'))
              : method === 'truemoney'
                ? `${t('payTmnBtn')}${chipsAmount ? ` (${baht.toLocaleString()} ${t('baht')})` : ''}`
                : `${t('createQrBtn')}${chipsAmount ? ` (${baht.toLocaleString()} ${t('baht')})` : ''}`}
        </button>
      </form>

      <div className="bs-trust">
        <span>{t('trustCheckId')}</span>
        <span>{method === 'truemoney' ? t('trustTmnVerify') : t('trustNoFake')}</span>
        <span>{t('trustChat24')}</span>
      </div>
    </>,
  );
}
