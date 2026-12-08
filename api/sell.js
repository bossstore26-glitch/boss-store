// 28 พ.ย. ร้านสั่ง: หน้า "ขายเหรียญให้ร้าน" (ฝากขาย) — เตรียมไว้ ปิดอยู่จนกว่าร้านเปิด web_sell ที่คอมร้าน
// GET  ?game=royal&id=123 → { open, registered, bank_hint, terms, terms_version, receive_id, rate, min_coins }
// POST { game, game_id, coins, kyc?: { name, national_id, bank, account, image, accept } }
//      → { status: ok | need_kyc | closed | limited | bad | error, message, code, receive_id, est_thb, bank_hint }
export const config = { maxDuration: 30, api: { bodyParser: { sizeLimit: '4mb' } } };

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const bot = process.env.BOT_URL;
  if (!bot) return res.status(200).json({ open: false, status: 'closed', message: 'ยังไม่เปิดรับฝากขายเหรียญ' });
  const base = bot.replace(/\/$/, '');
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  try {
    if (req.method === 'GET') {
      const game = String(req.query?.game ?? 'royal').toLowerCase() === 'siam' ? 'siam' : 'royal';
      const id = String(req.query?.id ?? '').replace(/\D/g, '').slice(0, 12);
      const r = await fetch(`${base}/shop/sell/check?game=${game}&id=${id}`, { signal: AbortSignal.timeout(8000) });
      return res.status(200).json(await r.json());
    }
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'GET, POST');
      return res.status(405).end('Method Not Allowed');
    }
    const b = req.body || {};
    // 28 พ.ย.: ถามสถานะคำขอ (โอนเงินแล้ว + สลิป) · รหัสลับส่งใน body ไม่ใส่ใน URL
    // 2 ธ.ค.: cancel = ลูกค้ายกเลิกคำขอเอง (ยังไม่จ่าย) · 3 ธ.ค.: transferred = ลูกค้ากด "โอนเหรียญเรียบร้อยแล้ว"
    if (b.action === 'status' || b.action === 'cancel' || b.action === 'transferred') {
      const r = await fetch(`${base}/shop/sell/${b.action}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: String(b.code ?? '').toUpperCase().slice(0, 8), token: String(b.token ?? '').slice(0, 64) }),
        signal: AbortSignal.timeout(15000),
      });
      return res.status(200).json(await r.json());
    }
    const kyc = b.kyc && typeof b.kyc === 'object' ? {
      name: String(b.kyc.name ?? '').slice(0, 120),
      phone: String(b.kyc.phone ?? '').replace(/\D/g, '').slice(0, 10),
      national_id: String(b.kyc.national_id ?? '').replace(/\D/g, '').slice(0, 13),
      extra_ids: (Array.isArray(b.kyc.extra_ids) ? b.kyc.extra_ids : []).slice(0, 3).map((x) => String(x).replace(/\D/g, '').slice(0, 12)),
      adult: b.kyc.adult === true,
      consent: b.kyc.consent === true,
      bank: String(b.kyc.bank ?? '').slice(0, 8),
      account: String(b.kyc.account ?? '').replace(/\D/g, '').slice(0, 15),
      image: String(b.kyc.image ?? ''),
      accept: String(b.kyc.accept ?? '').slice(0, 40),
      // 1 ธ.ค.: ลูกค้าเลือกบัญชีที่เคยเติม (ลำดับ) แทนการกรอกเลขบัญชี
      account_pick: Number.isInteger(b.kyc.account_pick) && b.kyc.account_pick >= 0 && b.kyc.account_pick < 50 ? b.kyc.account_pick : undefined,
    } : undefined;
    const fullAccount = String(b.full_account ?? '').replace(/\D/g, '').slice(0, 15);
    const accountPick = Number.isInteger(b.account_pick) && b.account_pick >= 0 && b.account_pick < 50 ? b.account_pick : undefined;
    const r = await fetch(`${base}/shop/sell/new`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ game: String(b.game ?? ''), game_id: String(b.game_id ?? ''), coins: String(b.coins ?? ''), kyc, ip,
        wait_transfer: b.wait_transfer === true,
        ...(fullAccount ? { full_account: fullAccount } : {}),
        ...(accountPick !== undefined ? { account_pick: accountPick } : {}) }),
      signal: AbortSignal.timeout(25000),
    });
    return res.status(200).json(await r.json());
  } catch {
    return res.status(200).json({ open: false, status: 'error', message: 'เชื่อมต่อร้านไม่ได้ชั่วคราว กรุณาลองใหม่ หรือทักแชทเพจ' });
  }
}
