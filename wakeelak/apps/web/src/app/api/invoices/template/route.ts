/** نموذج ملف الاستيراد. */
export function GET() {
  const csv = [
    "رقم الفاتورة,اسم العميل,الجوال,المبلغ,تاريخ الاستحقاق,الوصف,رابط الدفع",
    "1050,خالد للمقاولات,966501234567,850,2026-12-31,صيانة شهرية,",
    ",سارة أحمد,+966 55 111 2222,320.50,15/01/2027,باقة العناية,https://pay.example.com/abc",
  ].join("\r\n");
  return new Response("\uFEFF" + csv + "\r\n", { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="wakeelak-invoices-template.csv"' } });
}
