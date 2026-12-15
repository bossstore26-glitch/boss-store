// หน้าเว็บถามว่าเกม/ช่องทางจ่ายไหนเปิดอยู่ (ปิดชั่วคราวได้จากแผงควบคุมที่คอมร้าน)
// offline = ติดต่อคอมร้านไม่ได้ → หน้าเว็บปิดรับเงินทั้งหมด
import { shopStatus } from './_shop.js';

export default async function handler(req, res) {
  const { games, methods, offline, promo, notice, maintenance, sell, maint } = await shopStatus();
  // 21 พ.ย.: ?health=1 ให้ UptimeRobot เช็กจากนอกเครื่อง · คอมร้าน/ngrok/บอทดับ → 503 → เตือน Telegram
  if (req.query?.health) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(offline ? 503 : 200).send(offline ? 'BOSS_DOWN' : 'BOSS_OK');
  }
  // 26 พ.ย.: ngrok หมดโควตา · 15 ธ.ค.: ลด s-maxage เหลือ 10 วิ ให้กดปิดปรับปรุง/เปิดร้านทันทีขึ้นหน้าเว็บไว
  res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=10, stale-while-revalidate=10');
  return res.status(200).json({ games, methods, offline, promo: offline ? null : promo,
                                notice: offline ? '' : notice || '', maintenance: maintenance || null,
                                sell: !offline && sell === true,
                                maint: !offline && maint ? maint : null });
}
