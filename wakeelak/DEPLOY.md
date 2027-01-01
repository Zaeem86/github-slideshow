# خطة نشر وكيلك على خادم

هذه الخطة لتشغيل المنصة للإطلاق التجريبي (حتى عشرات المحلات) على خادم واحد. كل ما يلزم في المستودع:

| الملف | دوره |
|---|---|
| `Dockerfile` | صورة واحدة للتطبيق والعامل الخلفي والترحيلات |
| `docker-compose.yml` | الخدمات: PostgreSQL، Redis، الترحيلات، التطبيق، العامل |
| `deploy/docker-compose.prod.yml` | طبقة الإنتاج: يغلق منافذ القاعدة وRedis، ويفرض كلمة مرور، ويضيف Caddy |
| `deploy/Caddyfile` | HTTPS تلقائي (شهادة Let's Encrypt وتجديدها) وترويسات الأمان |
| `deploy/backup.sh` | نسخة احتياطية يومية مضغوطة مع حذف ما مضى عليه 14 يوماً |

```
الإنترنت ──443──► Caddy ──► web (Next.js) ──► PostgreSQL
                                 │              ▲
                                 └──► Redis ◄── worker (الوكيل، واتساب، التذكيرات)
```

## ما جُرّب قبل كتابة هذه الخطة

على بيئة اختبار بـ Docker:

- ✅ بناء الصورة من الصفر، وتشغيل الخدمات كلها بطبقة الإنتاج.
- ✅ الترحيلات تعمل تلقائياً قبل التطبيق.
- ✅ `/api/health` سليم (القاعدة وRedis والعامل).
- ✅ HTTPS عبر Caddy، والتحويل من HTTP إلى HTTPS، وترويسة HSTS.
- ✅ إنشاء حساب محل عبر HTTPS، وملف الجلسة `secure` و`httpOnly`.
- ✅ القاعدة وRedis غير مفتوحين خارج شبكة Docker.
- ✅ نسخة احتياطية ثم استرجاعها في قاعدة جديدة بنفس البيانات.

ما لم يُجرَّب لأنه يحتاج حسابات وخادماً حقيقياً:

- شهادة HTTPS لنطاق حقيقي.
- واتساب من Meta، وStripe، ومفتاح Claude الحقيقي.

هذه هي خطوات التحقق في المرحلة 5 أدناه.

---

## المرحلة 0: قرارات قبل البدء (لك)

1. **النطاق:** مثل `app.wakeelak.com`. ستحتاج الوصول لإعدادات DNS الخاصة به.
2. **مزوّد الخادم ومنطقته:** اختر منطقة قريبة من المحلات (الخليج إن توفرت). بيانات عملاء المحلات شخصية؛ راجع متطلبات نظام حماية البيانات الشخصية في بلدك مع مختص قبل التشغيل الحقيقي. تذكّر أن نصوص المحادثات تُرسل إلى Claude API لمعالجتها.
3. **من يدخل الخادم:** شخص أو اثنان بمفاتيح SSH فقط.
4. **Stripe الآن أم لاحقاً:** في التجربة يكفي التفعيل اليدوي من «إدارة المنصة».

## المرحلة 1: تجهيز الخادم (ساعة تقريباً)

**المواصفات المقترحة للتجربة:** 2 معالج، 4 GB ذاكرة، 40 GB SSD، Ubuntu 24.04 LTS. البناء يحتاج نحو 2 GB ذاكرة، والصورة نحو 1.5 GB.

```bash
# 1) مستخدم بصلاحيات sudo ودخول بمفتاح SSH فقط
adduser deploy && usermod -aG sudo deploy
# انسخ مفتاحك العام إلى /home/deploy/.ssh/authorized_keys ثم في /etc/ssh/sshd_config:
#   PasswordAuthentication no
#   PermitRootLogin no
systemctl restart ssh
```

```bash
# 2) جدار الحماية: SSH و HTTP و HTTPS فقط
ufw allow OpenSSH && ufw allow 80/tcp && ufw allow 443/tcp && ufw enable
```

```bash
# 3) تحديثات الأمان التلقائية
apt update && apt install -y unattended-upgrades && dpkg-reconfigure -plow unattended-upgrades
```

```bash
# 4) Docker
curl -fsSL https://get.docker.com | sh && usermod -aG docker deploy
```

> ملاحظة: Docker يتجاوز قواعد ufw للمنافذ التي تنشرها الحاويات. لهذا تغلق طبقة الإنتاج منافذ القاعدة وRedis تماماً، ولا تنشر إلا 80 و443 عبر Caddy.

## المرحلة 2: النطاق (5 دقائق، والانتشار حتى ساعة)

أضف في DNS سجلاً من نوع `A` لـ `app` يشير إلى عنوان IP الخادم (و`AAAA` إن كان له IPv6). تحقّق:

```bash
dig +short app.example.com
```

## المرحلة 3: التشغيل (30 دقيقة)

```bash
sudo mkdir -p /opt/wakeelak && sudo chown deploy /opt/wakeelak
git clone https://github.com/Zaeem86/github-slideshow.git /opt/wakeelak/src
ln -s /opt/wakeelak/src/wakeelak /opt/wakeelak/app && cd /opt/wakeelak/app
cp .env.example .env && chmod 600 .env
```

املأ `.env`:

| المتغير | القيمة |
|---|---|
| `DOMAIN` | `app.example.com` |
| `APP_URL` | `https://app.example.com` |
| `POSTGRES_PASSWORD` | ناتج `openssl rand -hex 24` |
| `ENCRYPTION_KEY` | ناتج `openssl rand -base64 32`. **احفظه خارج الخادم أيضاً:** فقدانه يعني إعادة ربط واتساب لكل المحلات |
| `ANTHROPIC_API_KEY` | مفتاح Claude من Console. النموذج الافتراضي يتطلب احتفاظ Anthropic بالبيانات 30 يوماً؛ غيّر `AGENT_MODEL` إن كان ذلك غير مقبول لكم |
| `SUPPORT_EMAIL`، `SUPPORT_WHATSAPP` | كيف يصل إليكم أصحاب المحلات (اختياري لكن مستحسن) |
| `WHATSAPP_APP_SECRET`، `WHATSAPP_VERIFY_TOKEN` | من تطبيق Meta (المرحلة 4). الثاني نص عشوائي تختاره أنت |
| `STRIPE_*` | اتركها فارغة إن لم تفعّل Stripe بعد |
| `SMTP_URL`، `MAIL_FROM` | خدمة إرسال البريد (المرحلة 4). بدونها تعمل الدعوات بروابط ينسخها المالك، ولا تعمل «نسيت كلمة المرور» ولا تغيير بريد الدخول |
| `LEGAL_OPERATOR`، `LEGAL_BUSINESS_ID`، `LEGAL_ADDRESS`، `LEGAL_EMAIL`، `LEGAL_HOST`، `LEGAL_MAILER` | بيانات شركتك ومزوّد الخادم، تظهر في صفحات الخصوصية والشروط والكوكيز. ما يبقى فارغاً يظهر بين قوسين مع تنبيه أعلى الصفحة |

احذف أو علّق أي سطر من أسطر الخوادم التجريبية: `ANTHROPIC_BASE_URL`، `WHATSAPP_API_URL`، `STRIPE_API_URL`. لا يُترك `DATABASE_URL` و`REDIS_URL`؛ طبقة الإنتاج تضبطهما.

ثم:

```bash
docker compose -f docker-compose.yml -f deploy/docker-compose.prod.yml --profile app up -d --build
```

تحقّق:

```bash
docker compose -f docker-compose.yml -f deploy/docker-compose.prod.yml ps
curl -s https://app.example.com/api/health
```

يجب أن ترى `"ok":true`، والخدمات `web` و`worker` و`caddy` و`postgres` و`redis` تعمل، و`migrate` منتهية بالرمز 0.

> **الصفحات القانونية:** `/privacy` و`/terms` (وفيها اتفاقية معالجة البيانات) و`/cookies` باللغات الأربع، تصف ما تفعله المنصة فعلاً. لكنها نموذج كتبه مساعد برمجي، لا محامٍ: راجعها مع محامٍ مختص بحماية البيانات في فنلندا قبل استقبال المحلات. إن غيّرت نصوصها تغييراً جوهرياً فحدّث `LEGAL_VERSION` في `apps/web/src/lib/legal.ts`؛ كل محل يُسجَّل معه رقم النسخة التي وافق عليها مالكه وتاريخ الموافقة.

> لا تشغّل `npm run db:seed` على الخادم: يضيف محلاً تجريبياً بكلمات مرور معروفة.

### سجّل حساب المشرف فوراً

**أول حساب يُسجَّل هو مشرف المنصة.** افتح `https://app.example.com/signup` وسجّل حسابك مباشرة بعد التشغيل، وقبل أن تنشر الرابط لأحد. تأكد أن «إدارة المنصة» ظهرت في القائمة، ثم أضف مساعديك من «فريق المنصة».

إن سبقك أحد، أو أردت نقل الإشراف إلى حساب آخر (بعد تسجيله)، فمن الخادم:

```bash
docker compose -f docker-compose.yml -f deploy/docker-compose.prod.yml exec postgres psql -U postgres -d wakeelak -c "UPDATE platform_staff SET user_id = (SELECT id FROM users WHERE lower(email) = lower('you@example.com')) WHERE owner"
```

## المرحلة 4: ربط الخدمات الخارجية

### واتساب (Meta)

1. في تطبيق Meta للأعمال: **Webhook URL** = `https://app.example.com/api/webhooks/whatsapp`، و**Verify token** = قيمة `WHATSAPP_VERIFY_TOKEN`.
2. اشترك في حقل `messages`.
3. قدّم القوالب السبعة للاعتماد. نصوصها الحرفية في «الإعدادات ← واتساب» داخل اللوحة: `appointment_24h`، `appointment_2h`، وأربعة قوالب للفواتير، و`review_request` (طلب التقييم). قد تصنّف Meta قالب التقييم «تسويقياً» (سعره أعلى)، وهو اختياري: لا يُرسل إلا للمحل الذي يفعّله.
4. كل محل يربط رقمه من «الإعدادات» بمعرّف رقم الهاتف ورمز وصول دائم (System User).

### البريد الإلكتروني (دعوات الفريق و«نسيت كلمة المرور» وتأكيد تغيير البريد والملخص الصباحي)

1. اختر خدمة SMTP. **Brevo** خوادمها في أوروبا وفيها خطة مجانية (300 رسالة يومياً)، وتصلح Postmark أو Resend أو بريد شركتك.
2. وثّق نطاقك في الخدمة بإضافة سجلات DNS التي تعطيك إياها: **SPF** و**DKIM**، وأضف سجل **DMARC** (مثل `v=DMARC1; p=none; rua=mailto:you@example.com`). بدونها تذهب الرسائل إلى البريد المزعج.
3. ضع في `.env`: `SMTP_URL=smtps://USER:PASSWORD@HOST:465` (أو `smtp://…:587`)، و`MAIL_FROM="Wakeelak <no-reply@example.com>"` من النطاق الموثّق، و`LEGAL_MAILER` باسم الخدمة لصفحة الخصوصية.
4. جرّب: ادعُ نفسك ببريد آخر من صفحة «الفريق»، ثم جرّب «نسيت كلمة المرور» من صفحة الدخول، ثم «أرسل لي ملخص اليوم الآن» من الإعدادات.

الملخص الصباحي يرسله **العامل الخلفي**، فيحتاج هو أيضاً `SMTP_URL` و`MAIL_FROM` و`APP_URL` (ملف `.env` نفسه يصل إليه في Docker).

### مزامنة التقويم: Google وOutlook (اختياري)

تحتاج `ENCRYPTION_KEY` و`APP_URL` بنطاقك الحقيقي. بلا هذه المفاتيح لا يظهر زر الربط.

**Google** (في Google Cloud Console):
1. أنشئ مشروعاً وفعّل **Google Calendar API**.
2. أعد شاشة الموافقة (OAuth consent screen): النوع External، مع رابط سياسة الخصوصية `https://نطاقك/privacy`، والصلاحية `https://www.googleapis.com/auth/calendar.events.owned` مع `openid` و`email`.
3. أنشئ OAuth client من نوع Web application، ورابط الرجوع: `https://نطاقك/api/oauth/google/callback`.
4. ضع القيمتين في `GOOGLE_CLIENT_ID` و`GOOGLE_CLIENT_SECRET`.
5. **انشر التطبيق (In production) وقدّمه للتحقق.** في وضع Testing ينتهي الربط كل 7 أيام، وصلاحية التقويم تُعد حساسة فتحتاج مراجعة Google، وقبلها يرى المستخدم تحذيراً وعددهم محدود. ابدأ هذا مبكراً.

**Outlook** (في Microsoft Entra admin center):
1. App registrations ← New registration، والحسابات: حسابات أي مؤسسة والحسابات الشخصية.
2. رابط الرجوع (Web): `https://نطاقك/api/oauth/microsoft/callback`.
3. API permissions ← Microsoft Graph ← Delegated: `Calendars.ReadWrite` و`User.Read` و`offline_access` و`openid` و`email`.
4. Certificates & secrets ← سر جديد، وضع قيمته في `MICROSOFT_CLIENT_SECRET` ومعرف التطبيق في `MICROSOFT_CLIENT_ID`. **للسر تاريخ انتهاء** فسجّله وجدده قبله.
5. قد تمنع بعض المؤسسات موظفيها من الموافقة على تطبيق غير موثّق الناشر؛ وثّق الناشر (Publisher verification) إن ظهرت هذه الحالة.

راجع الشروط الحالية في موقعي Google وMicrosoft قبل التقديم فهي تتغير. ثم جرّب بحساب حقيقي: احجز موعداً وتأكد من ظهوره، ثم انقله في التقويم وتأكد من انتقاله في المنصة.

### بريد المحل (اختياري)

**بكلمة مرور التطبيق:** لا يحتاج أي إعداد على الخادم غير `ENCRYPTION_KEY`. يحتاج الخادم أن يسمح بالاتصال الصادر على المنافذ 993 و465 و587 (بعض المزوّدين يمنعون منافذ البريد حتى تطلب فتحها).

**زر «ربط Gmail»:** مطفأ افتراضياً، لأن صلاحية قراءة Gmail «مقيّدة» عند Google:
1. في مشروع Google نفسه فعّل **Gmail API**، وأضف الصلاحية `https://www.googleapis.com/auth/gmail.modify`، ورابط الرجوع `https://نطاقك/api/oauth/gmail/callback`.
2. ضع `GMAIL_SIGN_IN=1` مع `GOOGLE_CLIENT_ID` و`GOOGLE_CLIENT_SECRET`.
3. **للعموم** يلزم تحقق Google، ومع الصلاحيات المقيّدة التي تُخزَّن بياناتها على خادم يلزم **تقييم أمني من جهة خارجية يتجدد سنوياً**. قبل ذلك (وضع Testing) يعمل لمستخدمين تضيفهم أنت (بحد 100)، وينتهي الربط كل 7 أيام.
   راجع: https://developers.google.com/identity/protocols/oauth2/production-readiness/restricted-scope-verification

بعد الإعداد جرّب ببريد حقيقي: أرسل رسالة إليه، وانتظر دقيقة، وتأكد من ظهورها في صفحة «البريد»، ووافق على الرد وتأكد من وصوله، ثم احذف رسالة وابحث عنها في المهملات.

### الكتابة بالصوت (اختياري)

تعمل دون إعداد في المتصفحات التي فيها تعرف على الكلام. لتعمل في غيرها، أو لتختار أنت أين يذهب الصوت، اضبط خدمة تقبل طلب `/audio/transcriptions` الشائع (Whisper مستضافاً لدى مزوّد، أو على خادمك):

1. في `.env`: `STT_URL` (العنوان حتى `/v1`)، و`STT_API_KEY` إن لزم، و`STT_MODEL` (الافتراضي `whisper-1`).
2. ضع اسم المزوّد وبلده في `LEGAL_STT` ليظهر في سياسة الخصوصية، ووقّع معه اتفاقية معالجة بيانات.
3. جرّب بصوتك بالفنلندية والسويدية والعربية قبل الاعتماد عليها، وراجع سعر الدقيقة لدى المزوّد.

الميكروفون يحتاج HTTPS (متوفر مع Caddy في هذه الخطة).

### Stripe (اختياري)

1. أنشئ ثلاثة منتجات بأسعار شهرية، وضع معرّفاتها في `STRIPE_PRICE_STARTER` و`_GROWTH` و`_BUSINESS`.
2. أضف Webhook على `https://app.example.com/api/webhooks/stripe` بالأحداث:
   - `checkout.session.completed`
   - `customer.subscription.created`
   - `customer.subscription.updated`
   - `customer.subscription.deleted`
3. ضع `STRIPE_SECRET_KEY` و`STRIPE_WEBHOOK_SECRET`.
4. فعّل Customer Portal في إعدادات Stripe، مع السماح بتغيير الباقة والإلغاء.

بعد تعديل `.env`:

```bash
docker compose -f docker-compose.yml -f deploy/docker-compose.prod.yml --profile app up -d
```

## المرحلة 5: التحقق الحقيقي قبل أول محل (ساعة)

- [ ] أنشئ محلاً لفريقكم من `/signup`، وتأكد من ظهور «إدارة المنصة».
- [ ] الهاتف: أضف اللوحة إلى الشاشة الرئيسية في iPhone وAndroid، وتأكد من وصول تنبيه التحويل بالبريد.
- [ ] الضغط: `WORKER_CONCURRENCY` (عدد الردود في اللحظة نفسها، الافتراضي 5) يمكن رفعه في `.env` عند تأخر الردود؛ لا تتجاوز 40 دون رفع `max_connections` في PostgreSQL، وانتبه لحدود حسابك لدى Anthropic.
- [ ] نافذة المحادثة تقبل من العنوان الواحد 10 محادثات جديدة في الساعة و60 رسالة في 5 دقائق لكل محل، و200 محادثة جديدة في الساعة للمحل من الجميع (`apps/web/src/lib/widget-limits.ts`). تعتمد على أن Caddy هو الواجهة الوحيدة؛ إن وضعت وسيطاً أمامه (مثل Cloudflare) فاضبط `trusted_proxies`.
- [ ] الإشعارات: من «الإعدادات» ← «إشعارات المساعد» فعّلها على هاتف حقيقي، وأرسل إشعاراً تجريبياً، ثم أغلق اللوحة واحجز من نافذة المحادثة وتأكد من وصول الإشعار. (يحتاج الخادم اتصالاً صادراً على 443 إلى خدمات الإشعارات.)
- [ ] الدعم: من محل تجريبي أرسل رسالة، وتأكد من وصول التنبيه والرد بالبريد. ثم امنح إذن الدعم، وادخل من «تشخيص»، وتأكد أنك لا تستطيع تغيير شيء، ثم أنهِ الإذن.
- [ ] «جرّب وكيلك»: سؤال من قاعدة المعرفة يُجاب، وسؤال بلا جواب يُحوَّل لموظف.
- [ ] الودجت: ركّبه في صفحة تجريبية على نطاق آخر، وأرسل رسالة، وانتظر الرد.
- [ ] واتساب: اربط رقماً، وراسله من جوال، وتأكد من وصول الرد ومن حالة «قُرئت».
- [ ] احجز موعداً عبر واتساب، وقرّب وقت التذكير، وتأكد من وصول القالب. اكتب «إيقاف» وتأكد أن التذكير التالي لا يُرسل.
- [ ] التقييم: فعّل «طلبات التقييم» برابطك، وعلّم موعداً «تم»، وتأكد من وصول الرسالة (ترسل بعد ساعتين، وبين 9:00 و20:00).
- [ ] فاتورة: أنشئها لرقمك، وافتح رابط الدفع، واضغط «حوّلت المبلغ»، ثم أكّد من اللوحة.
- [ ] Stripe (إن فُعّل): اشتراك بوضع الاختبار، ثم إلغاء من البوابة.
- [ ] أوقف العامل (`docker compose ... stop worker`) وتأكد أن `/api/health` يعيد 503 خلال 5 دقائق وأن المراقبة نبّهتكم. ثم أعد تشغيله.

## المرحلة 6: النسخ الاحتياطي والمراقبة (30 دقيقة)

**النسخ اليومي:**

```bash
crontab -e
# أضف:
15 3 * * * /opt/wakeelak/app/deploy/backup.sh >> /var/log/wakeelak-backup.log 2>&1
```

**نسخة خارج الخادم:** انسخ مجلد `backups/` يومياً إلى تخزين خارجي (مثل `rclone` إلى تخزين متوافق مع S3). نسخة على نفس الخادم لا تحمي من فقدانه.

**تمرين الاسترجاع (مرة قبل الإطلاق، ثم شهرياً):**

```bash
gunzip -c backups/wakeelak-YYYY-MM-DD-HHMM.sql.gz | \
  docker compose -f docker-compose.yml -f deploy/docker-compose.prod.yml exec -T postgres psql -U postgres wakeelak
```

**المراقبة:**

- خدمة مراقبة خارجية تفحص `https://app.example.com/api/health` كل دقيقة وتنبّه عند غير 200.
- السجلات:

  ```bash
  docker compose -f docker-compose.yml -f deploy/docker-compose.prod.yml logs -f web worker
  ```

- راقب مساحة القرص: النسخ والسجلات وصور Docker القديمة تتراكم. نظّفها بـ `docker image prune`.

## المرحلة 7: التحديثات

```bash
cd /opt/wakeelak/src && git pull
cd /opt/wakeelak/app && ./deploy/backup.sh
docker compose -f docker-compose.yml -f deploy/docker-compose.prod.yml --profile app up -d --build
```

- الترحيلات تعمل تلقائياً قبل أن يبدأ التطبيق الجديد.
- انقطاع الخدمة أثناء إعادة التشغيل ثوانٍ. رسائل واتساب لا تضيع: Meta يعيد المحاولة، والطوابير في Redis محفوظة.
- **للتراجع:** `git checkout <النسخة السابقة>` ثم نفس أمر التشغيل. إن كان التحديث قد غيّر القاعدة بطريقة لا تتوافق مع النسخة السابقة، استرجع نسخة ما قبل التحديث.

## حدود هذا الإعداد ومتى نتجاوزه

- **خادم واحد يكفي للتجربة.** حد الطلبات (تسجيل الدخول والملاحظات) يُحفظ في ذاكرة التطبيق، فيفترض نسخة واحدة من `web`. عند تشغيل أكثر من نسخة ننقله إلى Redis.
- **القاعدة على نفس الخادم.** عند تجاوز التجربة، الأفضل قاعدة مُدارة بنسخ تلقائي واسترجاع لأي لحظة.
- **الصورة كبيرة (~1.5 GB)** لأنها تحمل أدوات البناء. تصغيرها ممكن لاحقاً (وضع `standalone` في Next.js) ولا يؤثر على التجربة.

## الجدول الزمني المقترح

| اليوم | العمل |
|---|---|
| 1 | المراحل 0–3: الخادم والنطاق والتشغيل |
| 1–3 | المرحلة 4: Meta يراجع القوالب (قد يستغرق أياماً، فقدّمها مبكراً)، وStripe |
| 3 | المرحلتان 5 و6: التحقق الكامل والنسخ والمراقبة |
| 4 | أول محل حسب [`PILOT.md`](PILOT.md) |
