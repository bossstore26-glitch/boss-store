// ลูกค้าอัปโหลดสลิปพร้อมเพย์ → ส่งต่อให้บอทที่คอมร้านตรวจกับ Slip2Go
// body: { code: รหัสรายการ 6 ตัว, image: 'data:image/jpeg;base64,...' (หน้าเว็บย่อภาพให้แล้ว) }
// ตอบ: { status: paid | review | rejected | retry | locked | busy | bad | error, message }
// maxDuration: Slip2Go ตอบช้าได้ (ค่าเริ่ม Vercel 10 วิ ตัดกลางทาง → หน้าเว็บขึ้น "เชื่อมต่อไม่ได้" 7 พ.ย.)
export const config = { maxDuration: 60, api: { bodyParser: { sizeLimit: '4mb' } } };

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).end('Method Not Allowed');
  }
  const code = String(req.body?.code ?? '').toUpperCase();
  const image = String(req.body?.image ?? '');
  if (!/^[A-Z0-9]{6}$/.test(code)) return res.status(400).json({ status: 'bad', message: 'รหัสรายการไม่ถูกต้อง' });
  if (!/^data:image\/(jpeg|png|webp);base64,/.test(image) || image.length > 4_000_000) {
    return res.status(400).json({ status: 'retry', message: 'กรุณาเลือกไฟล์ภาพสลิป (JPG/PNG)' });
  }

  const bot = process.env.BOT_URL;
  if (!bot) return res.status(503).json({ status: 'error', message: 'ระบบยังไม่พร้อม กรุณาทักแชทเพจ' });
  // verify = สลิปยืนยันตัวตน 0.10 บาท (ร้านสั่ง 14 พ.ย.) · truemoney = สลิปทรูมันนี่ลูกค้าใหม่เก็บไว้ไม่ตรวจ API (4 ธ.ค.)
  const isTmn = !!req.body?.truemoney;
  const path = isTmn ? '/shop/tmn/slip' : (req.body?.verify ? '/shop/pp/verify' : '/shop/pp/slip');
  try {
    const r = await fetch(`${bot.replace(/\/$/, '')}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'ngrok-skip-browser-warning': '1' },
      // IP ลูกค้า ให้บอทจำกัดจำนวนครั้ง/บล็อกคนอัปโหลดมั่ว (กันเผาโทเคน Slip2Go)
      body: JSON.stringify({
        code,
        image,
        ip: String(req.headers['x-forwarded-for'] || '').split(',')[0].trim(),
        ...(isTmn ? {
          game: String(req.body?.game ?? 'royal'),
          gameId: String(req.body?.gameId ?? '').replace(/\D/g, '').slice(0, 12),
          amount: Number(req.body?.amount) || 0,
        } : {
          bank: String(req.body?.bank ?? '').replace(/\D/g, '').slice(0, 15),
          lang: String(req.body?.lang ?? '').slice(0, 2),
        }),
      }),
      signal: AbortSignal.timeout(45000),
    });
    const d = await r.json();
    return res.status(200).json({ status: d.status, message: d.message, triesLeft: d.tries_left, cooldown: Number(d.cooldown) || 0 });
  } catch {
    return res.status(503).json({
      status: 'error',
      message: 'เชื่อมต่อร้านไม่ได้ชั่วคราว กรุณาลองอัปโหลดใหม่อีกครั้ง หรือทักแชทเพจพร้อมสลิป',
    });
  }
}
