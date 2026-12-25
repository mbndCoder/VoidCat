<div dir="rtl">

<div align="center">

<img src="public/pwa-192x192.png" alt="آیکون VoidCat" width="88" />

# VoidCat (وُیدکت)

**میز کار تک‌کارتی با آینهٔ هوش مصنوعی صادق و ضدچاپلوسی.**

یک کارت روی صفحه. بدون استریک. بدون نمودار. بدون هیجان‌سازی فیک. محلی-محور، متن‌باز و قابل استفاده در حالت آفلاین.

<p>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-GNU%20AGPL--3.0--or--later-d97706?style=flat-square" alt="License: GNU AGPL-3.0-or-later" /></a>
  <img src="https://img.shields.io/badge/storage-local--first%20IndexedDB-18181b?style=flat-square" alt="Local-First IndexedDB" />
  <img src="https://img.shields.io/badge/AI-BYOK%20provider--agnostic-18181b?style=flat-square" alt="BYOK Provider-Agnostic" />
  <img src="https://img.shields.io/badge/languages-13%20(RTL%20%2B%20LTR)-18181b?style=flat-square" alt="13 Languages" />
  <img src="https://img.shields.io/badge/ads%20%26%20telemetry-zero-18181b?style=flat-square" alt="Zero Ads and Telemetry" />
  <img src="https://img.shields.io/badge/tests-93%2F93%20passing-18181b?style=flat-square" alt="Tests: 93/93 Passing" />
</p>

<p>
  <strong><a href="README.md">🇬🇧 English Version</a></strong>
  &nbsp;·&nbsp;
  <a href="GUIDE.fa.md">راهنمای کامل</a>
  &nbsp;·&nbsp;
  <a href="RULES.fa.md">قوانین و ایمنی</a>
  &nbsp;·&nbsp;
  <a href="PRIVACY.fa.md">حریم خصوصی</a>
</p>

<p>
  <a href="https://mbnd.ir/coffee">
    <img src="docs/assets/btn_coffee_fa.png" alt="یه قهوه مهمونم کن!" width="248" />
  </a>
</p>

<br />

<img src="docs/assets/voidcat_hero_fa.png" alt="بنر معرفی VoidCat به فارسی" width="100%" />

</div>

<br />

> **تفاوت اصلی VoidCat:** بیشتر اپ‌های بهره‌وری با نمودار، امتیاز، استریک و نشان‌های براق سعی می‌کنند شما را داخل اپ نگه دارند. بیشتر چت‌بات‌های هوش مصنوعی هم طوری آموزش دیده‌اند که با هر حرفی که راحتتان می‌کند موافقت کنند. VoidCat دقیقاً برعکس عمل می‌کند: فقط یک کارت واقعی نشان می‌دهد، بقیه را پنهان می‌کند، چاپلوسی نمی‌کند و هدفش این است که زود اپ را ببندید و سراغ کار واقعی بروید.

---

<p align="center">
  <sub>
    <a href="#launch-film">ویدیوی لانچ</a> ·
    <a href="#mechanisms">سازوکارها</a> ·
    <a href="#science">علم (۲۴ محور)</a> ·
    <a href="#faq">سوالات متداول</a> ·
    <a href="#architecture">معماری</a> ·
    <a href="#quick-start">اجرای محلی</a> ·
    <a href="#downloads">دانلودها</a>
  </sub>
</p>

---

<a id="launch-film"></a>

## ویدیوی لانچ

روی پیش‌نمایش زیر بزنید تا ویدیوی بهینه‌شدهٔ `1080p` (`1.5 MB`، `۲۴` ثانیه، افکت صوتی ارگانیک استریو، بدون موسیقی) باز شود. برای دیدن GIF کامل اجرای واقعی دسکتاپ شامل تخلیه ذهنی، سپر حیاتی، خردکن، سیاه‌چاله و چت آنلاین با وُید، به [راهنمای کامل](GUIDE.fa.md#desktop-demo) بروید.

<div align="center">
  <a href="docs/assets/voidcat_launch_en.mp4">
    <img src="docs/assets/voidcat_launch_preview.gif" alt="پیش‌نمایش ویدیوی لانچ VoidCat (برای نسخه 1080p با صدا کلیک کنید)" width="100%" />
  </a>
  <br />
  <sub><a href="docs/assets/voidcat_launch_en.mp4">باز کردن نسخه کامل 1080p MP4 (حجم 1.5 MB · افکت صوتی طبیعی · بدون موسیقی)</a> · <a href="GUIDE.fa.md#desktop-demo">مشاهده GIF کامل دمو در راهنما</a></sub>
</div>

---

## نمایش تم‌های Void و Clay + آسمان من (نسخه فارسی)

<div align="center">
  <img src="docs/assets/voidcat_mobile_triptych_fa.png" alt="نمایش سه‌گانه فارسی VoidCat: تم تیره، تم روشن و آسمان من" width="100%" />
  <br />
  <sub>تم Void (مشکی مات #000000) · تم Clay (کاغذی گرم #E6E1D6) · آسمان من (بدون امتیاز و استریک)</sub>
</div>

<br />

<div align="center">
  <img src="docs/assets/voidcat_states_loop.gif" alt="شش حالت واقعی کاراکتر VoidCat" width="88%" />
  <br />
  <sub>شش حالت واقعی رابط کاربری: آماده · در حال فکر · خردکن · استراحت · آفلاین/خطای کاموا · خواب</sub>
</div>

---

## گالری اسکرین‌شات‌ها

<table>
  <tr>
    <td align="center" width="33%"><img src="docs/assets/store/store_01_focus_void.png" alt="تونل تمرکز Void" /><br /><sub>تونل تک‌کارتی (Void)</sub></td>
    <td align="center" width="33%"><img src="docs/assets/store/store_02_clay_daylight.png" alt="تم روشن Clay" /><br /><sub>حالت روز (Clay)</sub></td>
    <td align="center" width="33%"><img src="docs/assets/store/store_03_brain_dump.png" alt="صفحه تخلیه ذهنی" /><br /><sub>تخلیه ذهنی آزاد</sub></td>
  </tr>
  <tr>
    <td align="center" width="33%"><img src="docs/assets/store/store_04_void_chat.png" alt="چت با وُید" /><br /><sub>پاپ‌آپ وُید</sub></td>
    <td align="center" width="33%"><img src="docs/assets/store/store_05_offline.png" alt="حالت آفلاین دستی" /><br /><sub>صف دستی آفلاین</sub></td>
    <td align="center" width="33%"><img src="docs/assets/store/store_06_my_sky.png" alt="آسمان من" /><br /><sub>آسمان من (بی‌عدد)</sub></td>
  </tr>
</table>

---

## چرا VoidCat ساخته شد؟

خیلی از آدم‌ها به‌خاطر نداشتن یک اپ لیستِ پیچیده‌تر متوقف نمی‌شوند؛ دقیقاً به‌خاطر شلوغی و فشار همین ابزارها قفل می‌کنند:

- دیدن ۲۰ کار روی صفحه باعث فلج تصمیم‌گیری می‌شود.
- برچسب قرمز «عقب‌افتاده» و خراب شدن استریک یک روز سخت را به شرم و فرار طولانی تبدیل می‌کند.
- بازی‌سازی (امتیاز، XP، نشان، کاغذرنگی) قبل از انجام کار واقعی دوپامین می‌دهد و مغز را دنبال تیک زدن در اپ می‌فرستد، نه کار بیرونی.
- چت‌بات‌های معمولی بیش از حد تأیید و چاپلوسی می‌کنند و وقتی کسی تصمیم به تسلیم شدن می‌گیرد آرام سر تکان می‌دهند.

VoidCat مثل یک **گچ موقت** طراحی شده است، نه یک قفس همیشگی. هدف روشن شدن یک قدم، عمل صادقانه متناسب با انرژی واقعی، و بستن اپ است.

---

## برای چه کسانی مناسب است (و برای چه کسانی نیست)

**مناسب برای:**
- افرادی با فلج تصمیم‌گیری، فرسودگی، خلق پایین، بی‌انگیزگی پایدار (آنهدونیا)، اصطکاک اجرایی شبیه ADHD یا چرخه‌های وسواسی برنامه‌ریزی.
- کسانی که درد مزمن، میگرن، معلولیت یا شرایط خاص عصبی دارند و به ابزاری نیاز دارند که طول جمله، سرعت و اندازهٔ قدم را با واقعیت بدنشان تطبیق دهد (`<user_truth>`).
- دانشجویان، مهندسان، نویسندگان، فریلنسرها و آدم‌های عادی خسته از ابزارهای شلوغ چندستونه.
- کسانی که ثبت‌نام اجباری، آماربرداری و قفل شدن روی یک شرکت خاص را نمی‌خواهند.

**مناسب نیست برای:**
- تیم‌هایی که بورد کانبان اشتراکی، چارت گانت یا مدیریت وابستگی بین چند نفر می‌خواهند.
- کسانی که به استریک، امتیاز، جدول برترین‌ها، حیوان خانگی گریان یا جشن‌های پرزرق‌وبرق عادت دارند.
- جایگزینی پزشک، روان‌شناس یا سرویس اورژانس (جزئیات کامل مرزها و خطوط بحران در [RULES.fa.md](RULES.fa.md)).

---

<a id="mechanisms"></a>

## سازوکارهای اصلی

| سازوکار | چه کاری انجام می‌دهد | چرا وجود دارد |
|---|---|---|
| **تونل تک‌کارتی (The Blinder)** | همیشه فقط ۱ کارت فعال روی صفحه است؛ بقیه در صف مخفی می‌مانند. | جلوگیری از پر شدن حافظه کاری و مقایسهٔ بصری بی‌پایان بین کارها. |
| **تخلیه ذهنی + نوار انرژی** | متن آزاد، خط‌به‌خط یا صدا می‌گیرد و کنار انرژی واقعی (پیش‌فرض `50%`) می‌گذارد. | بیرون ریختن شلوغی ذهن بدون فرم‌های پیچیدهٔ اولیه. |
| **خردکن بازگشتی (Shredder)** | هر کار ترسناک را به ۳ قدم فیزیکی کوچک تقسیم می‌کند (بازگشتی تا هر عمق). | کاهش اصطکاک شروع در لحظه‌های قفل ذهنی. |
| **سیاه‌چاله + سپر کار حیاتی** | کارهای `NORMAL` بی‌دردسر با Undo حذف می‌شوند. کارهای `CRITICAL` (امتحان، قبض، دارو، ددلاین سخت) برگشت می‌خورند مگر دلیل واقعی بنویسید. | حذف بی‌عذاب‌وجدان کارهای بی‌ارزش هم‌زمان با محافظت از کارهای پرعواقب. |
| **تایمر صادقانه و قابل تنظیم** | تایمر صعودی مبتنی بر تایم‌استمپ (`Date.now() - startedAt`) یا پومودوروی سفارشی، حالت مخفی و مهلت ۲ دقیقه‌ای پایان استراحت. | خواب رفتن گوشی زمان را صفر نمی‌کند؛ استراحت به تلاش واقعی گره می‌خورد. |
| **پاپ‌آپ وُید (ضدچاپلوسی)** | گفت‌وگو، ساخت، ویرایش، جایگزینی، تعویق و زمان‌بندی به ۱۳ زبان و گویش (و فینگلیش). پس از تغییر مستقیم کارت، خودکار بسته می‌شود. | جایگزینی هم‌زمان «فرمانده خشن» و «چت‌بات بله‌قربان‌گو» با یک آینهٔ واقعی. |
| **بررسی تیک سریع** | اگر کار طولانی چند ثانیه بعد از ظاهر شدن یا بدون تایمر تیک بخورد، آرام و رک می‌پرسد واقعاً انجام شده یا نه. | جلوگیری از تیک زدن خودکار بدون تحقیر یا امتیاز. |
| **موج‌سواری بر تکانه (۱۰ دقیقه)** | تایمر آرام (پیش‌فرض ۱۰ دقیقه) همراه با اقدام جایگزین برای رد کردن موج وسوسه. | فروکش کردن اوج تکانه بدون جنگ ارادهٔ فرسایشی. |
| **چرت موقت در برابر پایان روز** | توقف میان‌روز بدون پاک شدن وضعیت، یا جمع‌بندی شبانهٔ صادقانه و شروع تمیز فردا. | جلوگیری از انباشته شدن بدهی کارهای نیمه‌تمام. |
| **بازبینی هفتگی (روز هفتم)** | پس از ۷ روز تقویمی مجزا، الگوهای تکرارشونده را بررسی و یک تغییر واقعی پیشنهاد می‌دهد. | دیدن گیرهایی که در نگاه یک‌روزه پنهان می‌مانند. |
| **آسمان من (بی‌عدد)** | هر روز پایان‌یافته یک ستاره در آسمان پیمایشی می‌سازد (تست‌شده برای `1,200+` ستاره، بدون نمره، بدون استریک، بدون شکاف قرمز). | حس تداوم بدون تنبیه برای یک روز جامانده. |
| **حافظهٔ زندهٔ یکپارچه** | نگهداری نام، شرایط جسمی/عصبی، اهداف و یادآورهای `[REMIND:YYYY-MM-DDTHH:mm]`. خطوط دستی قفل‌اند؛ شوخی‌ها فیلتر می‌شوند. | جلوگیری از فراموش کردن کاربر یا ذخیرهٔ اطلاعات عجیب و شوخی. |
| **حالت آفلاین واقعی + Ghost Sync** | خردکن دستی، افزودن کارت، تعویق حیاتی و موج‌سواری بدون هیچ وابستگی به اینترنت؛ همگام‌سازی آرام هنگام بازگشت شبکه. | قطعی نت یا نبود کلید وسط کار شما را متوقف نمی‌کند. |
| **بستهٔ صوتی آفلاین (`tinyasr`)** | دانلود اختیاری و یک‌باره (`۳۰ تا ۳۸ مگابایت`) برای تمام ۱۳ زبان داخل تنظیمات. | تبدیل گفتار به متن روی خود دستگاه با WebAssembly و بدون آپلود صدا. |
| **ساعت و تقویم واقعی دستگاه** | خواندن دقیق تاریخ/ساعت/منطقه زمانی در تقویم‌های میلادی، شمسی و قمری. | محاسبهٔ دقیق عباراتی مثل «بنداز پنج‌شنبه ساعت ۵» یا «۳ روز دیگه ساعت ۱۷». |
| **آینهٔ سه‌ضربه و تلهٔ مینیمالیسم** | تشخیص کارت‌هایی که ۳+ بار رد یا موکول شده‌اند یا کارهای ریزِ پوشانندهٔ یک کار `CRITICAL` راکد، با نام بردن مستقیم از اصطکاک بدون تمسخر. | آشکار کردن الگوهای اهمال‌کاری پنهان زیر شلوغی‌های کاذب. |
| **بازبینی پروژهٔ ۲۰ روز راکد و حلقهٔ تحلیل** | هشدار محترمانه برای پروژه‌های ۲۰+ روز بی‌حرکت (نگه‌داشتن/آرشیو/حذف) و تشخیص ۵+ نوبت چت بدون کار واقعی در اجتناب معمولی. | پاکسازی تعهدات مرده و قطع چرخهٔ حرف زدن به‌جای شروع. |
| **گیت بازگشت، توقف اضطراری و `copyable_payload`** | بستن تمیز جلسات قبلی (از جمله بیداری خالی لغوشده)، امکان فریز اضطراری همراه با بررسی تکرار، و متن آمادهٔ کپی روی کارت. | وقفه‌های واقعی زندگی بدون بدهی قرمز یا بهم‌ریختگی ذخیره می‌شوند. |
| **پیش‌یادآور ۱۵ دقیقه‌ای، همگام‌سازی تب‌ها و پایداری** | یادآور ۱۵ دقیقه زودتر برای تعویق‌های بلندمدت `CRITICAL`، همگام‌سازی چند تب با `BroadcastChannel` و فراخوانی `navigator.storage.persist()` همراه با `AppErrorBoundary` کاملاً محلی. | محافظت از ددلاین‌ها و جلوگیری از پریدن داده بین تب‌ها. |
| **گاردهای ایمنی کد** | هوش مصنوعی هرگز حق `Done` کردن ندارد؛ حذف و تعویق خودسرانه بدون درخواست صریح به کارت تأیید تک‌کلیکی (همراه با تاریخ/ساعت) تبدیل می‌شوند. | لایهٔ دفاعی قطعی در کد حتی اگر مدل سبک‌تر اشتباه کند. |
| **ماتریس مخفی آیزنهاور × ۸۰/۲۰ و پارک کار حیاتی** | اولویت‌بندی پنهان بر اساس انرژی و اثر، و پارک کردن امن کارهای `CRITICAL` در پایان شب تا گم نشوند. | تصمیم‌گیری بدون شلوغ کردن صفحه و محافظت از تعهدات مهم. |
| **تایمر فراموش‌شده (`>180m`) و بازگشت پس از استراحت طولانی (`35m+`)** | اگر تایمر بیش از ۳ ساعت باز بماند مدت واقعی کار را می‌پرسد؛ پس از تفریح یا وقفهٔ طولانی، انرژی را بازتنظیم و یک گام ۲ دقیقه‌ای پیشنهاد می‌دهد. | ثبت صادقانهٔ زمان واقعی بدون جریمه کردن وقفه‌های طبیعی زندگی. |
| **فایروال لحن سفارشی، ارقام بومی و بهبود صدا** | تغییر لحن بدون تضعیف صداقت و ایمنی؛ یکسان‌سازی ارقام فارسی/عربی/انگلیسی؛ حذف تکرار تکه‌های صوتی اندروید و موج صدای حساس به سکوت؛ لینک مستقیم راهنمای کلید API رایگان داخل تنظیمات. | تجربهٔ روان روزمره در تمام زبان‌ها، گوشی‌ها و گویش‌ها. |

---

<a id="science"></a>

## مبانی علمی (معتبر، داوری‌شده و به‌روز)

VoidCat آگاهانه از افسانه‌های زرد روان‌شناسی فاصله می‌گیرد (نه «قانون ۲۱ روز»، نه «دیتوکس دوپامین» به معنای تحت‌اللفظی، نه «قانون جذب/فرکانس»، نه ادعای منسوخ «تخلیه اراده»). هر تصمیم طراحی روی پژوهش واقعی بنا شده است:

1. **نظریه بار شناختی (تونل تک‌کارتی)**
   Sweller, J. (1988). *Cognitive Load During Problem Solving: Effects on Learning*. Cognitive Science, 12(2), 257–285. [doi:10.1207/s15516709cog1202_4](https://doi.org/10.1207/s15516709cog1202_4)

2. **پسماند توجه (یک کار فعال)**
   Leroy, S. (2009). *Why is it so hard to do my work? The challenge of attention residue when switching between work tasks*. Organizational Behavior and Human Decision Processes, 109(2), 168–181. [doi:10.1016/j.obhdp.2009.04.002](https://doi.org/10.1016/j.obhdp.2009.04.002)

3. **اثر زایگارنیک و خاموش کردن حلقهٔ باز با برنامه‌ریزی مشخص (تخلیه ذهنی و بوم سفید)**
   Masicampo, E. J., & Baumeister, R. F. (2011). *Consider it done! Plan making can eliminate the cognitive effects of unfulfilled goals*. Journal of Personality and Social Psychology, 101(4), 667–683.

4. **فعال‌سازی رفتاری در افسردگی (همراه با تنظیم برای آنهدونیا)**
   Dimidjian, S., et al. (2006). *Randomized trial of behavioral activation, cognitive therapy, and antidepressant medication*. Journal of Consulting and Clinical Psychology, 74(4), 658–670.
   Cuijpers, P., et al. (2023). *Individual behavioral activation in the treatment of depression: A meta-analysis*. Psychotherapy Research, 33(7), 886–897.

5. **اثر توجیه بیش از حد و نظریه خودتعیین‌گری (چرا هیچ بازی‌سازی و XP نداریم)**
   Deci, E. L., Koestner, R., & Ryan, R. M. (1999). *A meta-analytic review of experiments examining the effects of extrinsic rewards on intrinsic motivation*. Psychological Bulletin, 125(6), 627–668 (`d = -0.28` تا `-0.40`). [doi:10.1037/0033-2909.125.6.627](https://doi.org/10.1037/0033-2909.125.6.627)
   Ryan, R. M., & Deci, E. L. (2000). *Self-Determination Theory*. American Psychologist, 55(1), 68–78. [doi:10.1037/0003-066X.55.1.68](https://doi.org/10.1037/0003-066X.55.1.68)

6. **خودکارآمدی مبتنی بر تسلط واقعی (تأیید تلاش پس از کار)**
   Bandura, A. (1977). *Self-efficacy: Toward a unifying theory of behavioral change*. Psychological Review, 84(2), 191–215.

7. **مقابلهٔ ذهنی و نیت‌های اجرایی (`WOOP` و الگوی اگر-آنگاه)**
   Gollwitzer, P. M. (1999). *Implementation intentions: Strong effects of simple plans*. American Psychologist, 54(7), 493–503.
   Gollwitzer, P. M., & Sheeran, P. (2006). *Implementation intentions meta-analysis*. Advances in Experimental Social Psychology, 38, 69–119 (`d = 0.65` در ۹۴ آزمون). [doi:10.1016/S0065-2601(06)38002-1](https://doi.org/10.1016/S0065-2601(06)38002-1)
   Oettingen, G. (2014). *Rethinking Positive Thinking*. Current.

8. **نظریه فرایند متناقض (جایگزینی مثبت به‌جای لیست «نکن»)**
   Wegner, D. M. (1994). *Ironic Processes of Mental Control*. Psychological Review, 101(1), 34–52. [doi:10.1037/0033-295x.101.1.34](https://doi.org/10.1037/0033-295x.101.1.34)

9. **موج‌سواری بر تکانه (Urge Surfing)**
   Bowen, S., & Marlatt, A. (2009). *Surfing the urge: Brief mindfulness-based intervention*. Psychology of Addictive Behaviors, 23(4), 666–671. [doi:10.1037/a0017127](https://doi.org/10.1037/a0017127)

10. **ریتم‌های اولترادین، وقفه‌های کوتاه و لختی خواب**
    Kleitman, N. (1982). *Basic rest-activity cycle: 22 years later*. Sleep, 5(4), 311–317.
    Albulescu, P., et al. (2022). *Micro-breaks meta-analysis*. PLOS ONE (`22` نمونه، `N = 2,335`؛ افزایش نشاط `d = 0.36` و کاهش خستگی `d = 0.35`).
    Tassi, P., & Muzet, A. (2000). *Sleep inertia*. Sleep Medicine Reviews, 4(4), 341–353. [doi:10.1053/smrv.2000.0098](https://doi.org/10.1053/smrv.2000.0098)

11. **انعطاف‌پذیری روان‌شناختی (`ACT`)**
    Hayes, S. C., et al. (2006). *Acceptance and Commitment Therapy: Model, Processes and Outcomes*. Behaviour Research and Therapy, 44(1), 1–25. [doi:10.1016/j.brat.2005.06.006](https://doi.org/10.1016/j.brat.2005.06.006)

12. **شکل‌گیری واقعی عادت (چرا افسانهٔ ۲۱ روز رد می‌شود)**
    Lally, P., et al. (2010). *How are habits formed: Modelling habit formation in the real world*. European Journal of Social Psychology, 40(6), 998–1009 (میانه: `66` روز، بازه: `18` تا `254` روز؛ یک روز جامانده مسیر را نابود نمی‌کند). [doi:10.1002/ejsp.674](https://doi.org/10.1002/ejsp.674)

13. **خطای پیش‌بینی پاداش دوپامین (پرهیز از تشویق قبل از کار)**
    Schultz, W., Dayan, P., & Montague, P. R. (1997). *A neural substrate of prediction and reward*. Science, 275(5306), 1593–1599. [doi:10.1126/science.275.5306.1593](https://doi.org/10.1126/science.275.5306.1593)

14. **نشخوار فکری در برابر اقدام مشخص و شبیه‌سازی فرایند**
    Nolen-Hoeksema, S., Wisco, B. E., & Lyubomirsky, S. (2008). *Rethinking rumination*. Perspectives on Psychological Science, 3(5), 400–424. [doi:10.1111/j.1745-6924.2008.00088.x](https://doi.org/10.1111/j.1745-6924.2008.00088.x)
    Pham, L. B., & Taylor, S. E. (1999). *From thought to action: Effects of process- versus outcome-based mental simulations on performance*. Personality and Social Psychology Bulletin, 25(2), 250–260. [doi:10.1177/0146167299025002010](https://doi.org/10.1177/0146167299025002010)

15. **انزوای اجتماعی، بدتنظیمی هیجانی و قصد متناقض**
    Holt-Lunstad, J., et al. (2015). *Loneliness and social isolation as risk factors for mortality: a meta-analytic review*. Perspectives on Psychological Science, 10(2), 227–237. [doi:10.1177/1745691614568352](https://doi.org/10.1177/1745691614568352)
    دلیل اینکه وُید جایگزین روابط انسانی نمی‌شود و در صورت کناره‌گیری کاربر محترمانه به دنیای واقعی ارجاع می‌دهد.
    Frankl, V. E. (قصد متناقض در لوگوتراپی): کاهش جنگ کنترل مضطربانه بدون موعظه.
    *دقت بالینی دربارهٔ RSD:* «حساسیت شدید به طرد (RSD)» یک مفهوم توصیفی رایج در کار با ADHD است و **تشخیص رسمی DSM-5/DSM-5-TR نیست**؛ صرفاً چرایی استفاده از چهرهٔ خنثی و حذف اعلان‌های سرزنش‌گر را توضیح می‌دهد.

16. **اثر شروع تازه (بوم سفید هر صبح)**
    Dai, H., Milkman, K. L., & Riis, J. (2014). *The Fresh Start Effect: Temporal Landmarks Motivate Aspirational Behavior*. Management Science, 60(10), 2563–2582. [doi:10.1287/mnsc.2014.1901](https://doi.org/10.1287/mnsc.2014.1901)

17. **مغالطهٔ برنامه‌ریزی (زمان تخمینی در برابر زمان واقعی)**
    Buehler, R., Griffin, D., & Ross, M. (1994). *Exploring the "planning fallacy": Why people underestimate their task completion times*. Journal of Personality and Social Psychology, 67(3), 366–381. [doi:10.1037/0022-3514.67.3.366](https://doi.org/10.1037/0022-3514.67.3.366)

18. **تفکیک شرم مخرب از مسئولیت رفتاری**
    Tangney, J. P., Stuewig, J., & Mashek, D. J. (2007). *Moral Emotions and Moral Behavior*. Annual Review of Psychology, 58, 345–372. [doi:10.1146/annurev.psych.56.091103.070145](https://doi.org/10.1146/annurev.psych.56.091103.070145)
    شرم هویتی («من آشغالم») فرار و انزوا می‌آورد، اما بازخورد رفتاری صادقانه زمینهٔ اصلاح و حرکت را می‌سازد.

19. **پایش آرام پیشرفت هدف**
    Harkin, B., et al. (2016). *Does monitoring goal progress promote goal attainment? A meta-analysis of the experimental evidence*. Psychological Bulletin, 142(2), 198–229. [doi:10.1037/bul0000025](https://doi.org/10.1037/bul0000025)

20. **توهم تکمیل زودهنگام (چرا از شعار و نمایش هدف دوری می‌کنیم)**
    Gollwitzer, P. M., Sheeran, P., Michalski, V., & Seifert, A. E. (2009). *When intentions go public: Does social reality widen the intention-behavior gap?* Psychological Science, 20(5), 612–618. [doi:10.1111/j.1467-9280.2009.02336.x](https://doi.org/10.1111/j.1467-9280.2009.02336.x)

21. **عدم تعادل تلاش و پاداش (فرسودگی همیشه تنبلی نیست)**
    Siegrist, J. (1996). *Adverse health effects of high-effort/low-reward conditions*. Journal of Occupational Health Psychology, 1(1), 27–41. [doi:10.1037/1076-8998.1.1.27](https://doi.org/10.1037/1076-8998.1.1.27)

22. **توجیه تلاش و ناهماهنگی شناختی (بدون قفل و هزینه غرق‌شده)**
    Aronson, E., & Mills, J. (1959). *The effect of severity of initiation on liking for a group*. Journal of Abnormal and Social Psychology, 59(2), 177–181. [doi:10.1037/h0047195](https://doi.org/10.1037/h0047195)

23. **برانگیختگی بهینه / قانون یرکس-دادسون (خرد کردن تدریجی آینده)**
    Yerkes, R. M., & Dodson, J. D. (1908). *The relation of strength of stimulus to rapidity of habit-formation*. Journal of Comparative Neurology and Psychology, 18(5), 459–482. [doi:10.1002/cne.920180503](https://doi.org/10.1002/cne.920180503)

24. **رد تخلیه اراده + پژوهش‌های جدید چاپلوسی هوش مصنوعی**
    Hagger, M. S., et al. (2016). *A Multilab Preregistered Replication of the Ego-Depletion Effect*. Perspectives on Psychological Science, 11(4), 546–573. [doi:10.1177/1745691616652873](https://doi.org/10.1177/1745691616652873)
    Cheng, M., et al. (2025). *Sycophantic AI Decreases Prosocial Intentions and Promotes Dependence*. [arXiv:2510.01395](https://arxiv.org/abs/2510.01395) (تأیید ۵۰٪ بیشتر از انسان روی ۱۱ مدل مطرح).
    Iftikhar, Z., et al. / Brown University (2025–2026): چارچوب ۱۵ تخلف اخلاقی چت‌بات‌های درمانی (بیش‌تأیید، همدلی فریبنده، بی‌توجهی به بستر واقعی و مدیریت بحران).
    Neff, K. (2021). *Fierce Self-Compassion*. Harper Wave (تفکیک شفقت قاطع از تنبلی و سهل‌انگاری).
    Linehan, M. (دیالکتیک اعتباربخشی + تغییر در DBT): پذیرش واقعی احساس بدون تأیید رفتار مخرب یا تسلیم دائمی.

> **یادداشت صادقانه دربارهٔ رفتار واقعی هوش مصنوعی:** هیچ مدل زبانی صددرصد قطعی نیست. در تست‌های تقابلی زنده روی `gemini-flash-lite-latest`، وُید در برابر تحقیر خود، معاملهٔ تسلیم («همیشه بخور و بخواب»)، قربانی‌نمایی و فشار احساسی، وابستگی به هوش مصنوعی، برنامه‌ریزی ۳ ساعتهٔ نوشن برای فرار و تیک سریع ۵ ثانیه‌ای محکم و رک ایستاد، و در عین حال درد واقعی و مرز خودآسیبی را درست رعایت کرد. با این حال مدل‌های کوچک گاهی ممکن است یک تایپوی ریز یا نوسان خفیف لحن داشته باشند؛ به همین دلیل قوانین حیاتی (ممنوعیت `Done` خودکار، قفل حذف و تعویق خودسرانه روی درد، و فیلتر شوخی از حافظه) مستقیماً با کد قطعی TypeScript در `src/core/logic.ts` محافظت می‌شوند.

---

## مقایسه با ابزارهای مشابه

| ابزار | نقطه قوت | تفاوت VoidCat |
|---|---|---|
| **Todoist / Notion / Linear** | دیتابیس، پروژه تیمی و نماهای متنوع | برای دیدن هم‌زمان ده‌ها کار ساخته شده‌اند؛ VoidCat صف را پنهان می‌کند تا فقط یک قدم اجرا شود. |
| **بولت ژورنال (کاغذی)** | تخلیه ذهن آرام و بدون صفحه نمایش | مکمل عالی برای نوشتن عمیق؛ VoidCat برای خردکن فوری، تایمر، جابه‌جایی زمان و آینهٔ صادق دیجیتال ساخته شده است. |
| **Finch / Duolingo** | همراه جذاب | تکیه بر استریک، XP و عذاب وجدان عاطفی؛ VoidCat خنثی، بی‌امتیاز و خروج‌محور است. |
| **Goblin.tools** | خرد کردن کار بزرگ | ابزارهای جداگانه؛ VoidCat خردکن، تایمر، حافظه و زمان‌بندی را در یک کارت جمع می‌کند. |
| **Clear / mostly / TaskDumpr** | رابط کاربری خلوت | لیست‌های ایستا بدون باتری انرژی، سپر حیاتی، بررسی تیک سریع یا گفت‌وگوی ضدچاپلوسی. |
| **چت‌بات‌های عمومی AI** | مکالمه روان | وزن‌های پیش‌فرض RLHF بهانه‌ها را بیش از حد تأیید می‌کنند و ساعت، کارت فعال و حافظهٔ قفل‌شده را گم می‌کنند. |

---

<a id="faq"></a>

## سوالات متداول (FAQ)

<details>
<summary><strong>چرا نمودار، چارت، امتیاز، نوار پیشرفت و استریک نداریم؟</strong></summary>

اول اینکه پژوهش دسی، کوئستنر و رایان (۱۹۹۹) نشان می‌دهد پاداش‌های بیرونیِ عددی انگیزهٔ درونی را تضعیف می‌کنند. دوم اینکه شکستن یک استریک باعث اثر «ولش کن دیگه» و رها کردن کل هفته می‌شود. پژوهش لالی و همکاران (۲۰۱۰) نشان داده جا انداختن یک روز مسیر ساخت عادت را نابود نمی‌کند. <strong>آسمان من</strong> بدون نمره و رنگ قرمز تداوم را آرام نشان می‌دهد.
</details>

<details>
<summary><strong>چرا وُید گاهی رک مخالفت می‌کند و مثل بقیهٔ چت‌بات‌ها همه چیز را تأیید نمی‌کند؟</strong></summary>

چون چاپلوسی و تأیید تسلیم آدم را داخل اجتناب حبس می‌کند. پژوهش چنگ و همکاران (۲۰۲۵) روی ۱۱ مدل نشان داد هوش مصنوعی ۵۰٪ بیشتر از انسان کاربر را تأیید می‌کند. اگر بگویی «من یک آشغالم و می‌خوام همیشه بخورم و بخوابم»، چت‌بات معمولی می‌گوید «آره هیچ اشکالی نداره، هیچ فشاری نیست». وُید ارزش تو را از کار خراب جدا می‌کند، توهین نمی‌کند، اما هرگز هم معامله‌ای با تسلیم دائمی نمی‌بندد.
</details>

<details>
<summary><strong>اگر بیمار باشم، درد مزمن داشته باشم یا افسردگی/مالیخولیا داشته باشم باز هم فشار می‌آورد؟</strong></summary>

خیر. وُید تفاوت بیماری حاد، میگرن، درد مزمن، معلولیت، تنوع عصبی و بی‌انگیزگی پایدار (آنهدونیا) را با اجتناب معمولی تشخیص می‌دهد. وقتی حتی <em>بعد از کار</em> انگیزه برنمی‌گردد، شعار «انگیزه بعد از عمل می‌آید» فوراً متوقف می‌شود. به‌علاوه، گارد قطعی کد در <code>src/core/logic.ts</code> نمی‌گذارد روی گزارش درد بدون درخواست صریح شما کارتی حذف یا به روز دیگری موکول شود.
</details>

<details>
<summary><strong>چرا جایگزین پزشک نیست ولی هی نمی‌گوید «برو پیش متخصص»؟</strong></summary>

حدود بالینی و حقوقی یک‌بار و شفاف در <a href="RULES.fa.md">قوانین</a> و <a href="PRIVACY.fa.md">حریم خصوصی</a> آمده است. تکرار رباتیک «برو دکتر، من فقط یک اپم» درهای کمک را روی کسی که همین الان خسته است می‌بندد. ارجاع اورژانسی منحصراً برای خطر فوری و خودآسیبی (`123` / `115` در ایران، `988` آمریکا/کانادا، `112` اروپا) فعال می‌شود.
</details>

<details>
<summary><strong>چرا نصف شب گیر نمی‌دهد که بخوابم؟</strong></summary>

برنامهٔ خواب و کار همه یکسان نیست. وُید فقط زمانی دربارهٔ خواب صحبت می‌کند یا ریتم خواب را در حافظه نگه می‌دارد که خودتان بحث خواب را شروع کنید و تأیید دهید.
</details>

<details>
<summary><strong>چرا صدا پیش‌فرض خاموش است و لرزش حذف شده است؟</strong></summary>

صداهای جشن، زنگ و لرزش‌های مداوم الگوهای اعتیادآور طراحی اپ‌های شرط‌بندی را تقلید می‌کنند. صدای داخل اپ پیش‌فرض خاموش است (قابل فعال‌سازی از تنظیمات) و تنظیمات لرزش نامعتبر حذف شدند.
</details>

<details>
<summary><strong>چرا باید کلید API خودم را وارد کنم (BYOK)؟</strong></summary>

ارائهٔ کلید اشتراکی رایگان یا تبلیغات و فروش داده می‌خواهد یا اشتراک پولی و قطعی مداوم سهمیه. با BYOK اپ کاملاً رایگان، بدون تبلیغ و بی‌طرف باقی می‌ماند: Gemini، سرویس‌های OpenAI-Compatible، Claude یا مدل محلی روی سیستم خودتان (`Ollama` / `LM Studio`).
</details>

<details>
<summary><strong>در ایران چطور کلید Gemini بگیرم؟</strong></summary>

Google AI Studio (`https://aistudio.google.com/apikey`) و API جمنای از ایران محدودند؛ برای استفاده از Gemini باید VPN روشن باشد و نسخهٔ جهانی مرورگر/ابزارها را نصب کنید (نه نسخه‌های محدود مارکت‌های داخلی). در غیر این صورت از درگاه‌های سازگار با OpenAI یا مدل محلی `Ollama` / `LM Studio` استفاده کنید.
</details>

<details>
<summary><strong>آیا می‌شود کامل آفلاین استفاده کرد؟</strong></summary>

بله. از صفحهٔ اول مستقیم وارد <strong>حالت آفلاین (دستی)</strong> شوید. خردکن دستی، افزودن کارت، تعویق کار حیاتی، موج‌سواری، تایمر صادقانه، آسمان من و بکاپ JSON کاملاً آفلاین کار می‌کنند و هنگام برگشت نت، Ghost Sync خلاصهٔ کارها را به وُید می‌دهد.
</details>

<details>
<summary><strong>چرا بستهٔ صوتی آفلاین (<code>tinyasr</code>) اختیاری و جدا است؟</strong></summary>

هر مدل کوانتیزه‌شده حدود `۳۰ تا ۳۸ مگابایت` حجم دارد. چسباندن ۱۳ مدل به هستهٔ اپ حجم دانلود اولیه را سنگین می‌کرد و جداسازی لایسنس `GPL-3.0-or-later` را به هم می‌زد. با دانلود اختیاری یک‌باره داخل تنظیمات، اپ اصلی سبک (`~459 kB` چانک اصلی) می‌ماند.
</details>

<details>
<summary><strong>آیا با وجود VoidCat هنوز به دفترچه یا بولت ژورنال نیاز دارم؟</strong></summary>

کارکردشان متفاوت است. ژورنال کاغذی برای فکر طولانی، تخلیهٔ احساسی و نوشتن بدون صفحه نمایش فوق‌العاده است. VoidCat برای شکستن اصطکاک اجرا، خرد کردن کار، زمان‌سنجی واقعی و بستن صف ذهن طراحی شده است. ترکیب هر دو بهترین نتیجه را می‌دهد.
</details>

<details>
<summary><strong>از کجا مطمئن باشم VoidCat شوخی‌هایم را ذخیره یا خطوط دستی حافظه را پاک نمی‌کند؟</strong></summary>

خطوطی که خودتان در تنظیمات وارد یا ویرایش می‌کنید (<code>manualMemoryLines</code>) برای هوش مصنوعی قفل و فقط‌خواندنی هستند و نه بازنویسی می‌شوند و نه حذف. شوخی‌ها و بازی‌های کلامی (مثل «من جوز هندی هستم می‌خواهم گندم بشوم») صریحاً از حافظه فیلتر می‌شوند و تست‌های خودکار رگرسیون محافظت از حافظه، پاکسازی کامل و تطبیق حذف را بررسی می‌کنند.
</details>

<details>
<summary><strong>چرا لایسنس <code>GNU AGPL-3.0-or-later</code> انتخاب شد و نه MIT؟</strong></summary>

MIT اجازه می‌دهد هر شرکتی کد را کپی کند، تغییرات را روی سرور خصوصی ببندد و بفروشد بدون آنکه سورس‌کد را پس بدهد. <code>AGPL-3.0-or-later</code> هر کسی را که نسخهٔ تغییریافته را توزیع یا روی وب ارائه کند مجبور می‌کند کل کد تغییرات را تحت همان لایسنس باز منتشر کند.
</details>

<details>
<summary><strong>دکمهٔ «یه قهوه مهمونم کن» یعنی قرار است تبلیغات یا اشتراک اجباری بیاید؟</strong></summary>

خیر. لینک `https://mbnd.ir/coffee` فقط داخل تنظیمات کنار آموزش و قوانین قرار دارد؛ کاملاً اختیاری است، هیچ پاپ‌آپ یا قفلی ندارد و وُید هرگز درباره‌اش صحبت نمی‌کند.
</details>

<details>
<summary><strong>آیا آسمان من برای بیش از ۱۰۰۰ روز بدون لگ و کندی کار می‌کند؟</strong></summary>

بله. تست‌های خودکار چیدمان قطعی، محدودسازی ایمن ارتفاع DOM مرورگر و حذف عناصر خارج از دید (<code>O(log N)</code> viewport culling) را روی <code>1,200+</code> ستاره تأیید می‌کنند.
</details>

---

<a id="architecture"></a>

## معماری فنی

```mermaid
flowchart LR
  U["کاربر (۱۳ زبان · Void / Clay / Auto)"] --> UI["React 19 + رابط ثابت تک‌کارتی"]
  UI --> S["Zustand Store (useVoidCatStore.ts)"]
  S --> L["گاردهای قطعی منطق (logic.ts)"]
  S --> DB["Dexie.js / IndexedDB (محلی-محور)"]
  S --> STT["Web Speech API یا بسته اختیاری tinyasr WASM"]
  L --> P["پرامپت XML ماژولار (masterPrompt.ts v4)"]
  P --> A["آداپتور AI (Gemini / OpenAI-Compat / Anthropic / Ollama)"]
  A --> PX["پروکسی Express (server.ts · ضد SSRF)"]
  PX --> LLM["سرویس‌دهنده انتخابی کاربر (BYOK)"]
  S --> OFF["صف دستی آفلاین + Ghost Sync"]
```

- **امنیت پروکسی (`server.ts`):** مسدودسازی کامل `SSRF` روی IPهای خصوصی، metadata و دامنه‌های wildcard همراه با پشتیبانی امن از Fake-IP VPN، هدرهای `X-Frame-Options: DENY` و `CSP`، پاسخ غیر-HTML/SVG، و سانسور خودکار کلیدها در پیام خطا.
- **باندل سبک و کاملاً آفلاین:** چانک اصلی `~459 kB` (`~120 kB` gzip)، بارگذاری تنبل (lazy) برای تنظیمات، حریم خصوصی، آموزش و آسمان من، و فونت‌های self-hosted (`Vazirmatn`، `Plus Jakarta Sans`، `JetBrains Mono`).
- **دروازهٔ کیفیت فعلی:** `tsc --noEmit` (۰ خطا)، `93/93` تست واحد و رگرسیون، بیلد `vite build` سالم با `60` ورودی PWA precache.

---

<a id="quick-start"></a>

## اجرای محلی

**پیش‌نیاز:** Node.js 20+

```bash
git clone https://github.com/mbndCoder/VoidCat.git
cd VoidCat
npm install
npm run dev
```

سپس `http://localhost:3000` را باز کنید، زبان و تم را برگزینید و کلید API خودتان را در **تنظیمات > هوش مصنوعی** وارد کنید (ببینید: [کلید API رایگان را از کجا بگیریم؟](GUIDE.fa.md#free-api-key)، [mnfst/awesome-free-llm-apis](https://github.com/mnfst/awesome-free-llm-apis) یا [open-free-llm-api/awesome-freellm-apis](https://github.com/open-free-llm-api/awesome-freellm-apis)) یا مستقیم وارد **حالت آفلاین** شوید.

```bash
npm run lint                                              # بررسی تایپ TypeScript
./node_modules/.bin/tsx --test src/core/logic.test.ts     # اجرای ۹۳ تست واحد و رگرسیون
npm run build                                             # بیلد تولیدی Vite + PWA
```

اگر سرور Express را شخصی میزبانی می‌کنید و می‌خواهید یک کلید Gemini سمت سرور بگذارید، `.env.example` را به `.env.local` کپی و `GEMINI_API_KEY` را تنظیم کنید (هرگز `.env.local` را کامیت نکنید).

---

## فهرست مستندات

| سند | فارسی | English |
|---|---|---|
| معرفی و مبانی علمی | `README.fa.md` (همین فایل) | [README.md](README.md) |
| راهنمای کامل استفاده | [GUIDE.fa.md](GUIDE.fa.md) | [GUIDE.md](GUIDE.md) |
| قوانین، ایمنی و لایسنس | [RULES.fa.md](RULES.fa.md) | [RULES.md](RULES.md) |
| حریم خصوصی و خروج داده | [PRIVACY.fa.md](PRIVACY.fa.md) | [PRIVACY.md](PRIVACY.md) |

---

<a id="downloads"></a>

## دانلود و نسخه‌های آماده

فایل‌های نصبی مستقیم و بدون نیاز به لاگین در **[صفحهٔ Releases گیت‌هاب](https://github.com/mbndCoder/VoidCat/releases)** منتشر می‌شوند. وضعیت دقیق امضای هر پلتفرم:

| پلتفرم | معماری‌ها / فرمت‌ها | وضعیت امضا | توضیح |
|---|---|---|---|
| **Web / PWA** | `VoidCat-web-pwa.zip` (آمادهٔ Cloudflare) | HTTPS | پیکربندی آماده برای Cloudflare Workers Static Assets (`wrangler.jsonc`). |
| **Android** | `arm64-v8a`، `armeabi-v7a`، `x86_64`، `universal` (`.apk` و `.aab`) | **امضاشده** | برای گوشی‌های جدید `arm64-v8a`، قدیمی `armeabi-v7a` و در صورت شک `universal`. |
| **Windows** | `x64` و `arm64` (`.msi` و NSIS `.exe`) | **بدون امضا** | اگر SmartScreen هشدار داد: *More info → Run anyway*. |
| **Linux** | `x86_64` و `arm64` (`.AppImage`، `.deb`، `.rpm`) | بستهٔ استاندارد | برای `.AppImage` دستور `chmod +x` بزنید یا `.deb`/`.rpm` نصب کنید. |
| **macOS** | `arm64` (اپل سیلیکون) و `x64` (اینتل) `.dmg` | **بدون امضا / بدون Notarization** | اجرای اول: کلیک‌راست → *Open* یا دستور `xattr -cr /Applications/VoidCat.app`. |
| **iOS** | `VoidCat-ios-unsigned.ipa` | **بدون امضا** | مستقیم از سافاری نصب نمی‌شود؛ با AltStore، Sideloadly، TrollStore یا امضای Xcode نصب کنید. |

*(به‌خاطر رایگان و متن‌باز بودن پروژه بدون تبلیغات، گواهی پولی Apple Developer و EV Code Signing ویندوز خریداری نشده است.)*

---

## نقشه راه

- **PWA (آماده):** قابل نصب با کش آفلاین و تنظیمات Cloudflare Workers Static Assets (`wrangler.jsonc` و `public/_headers`).
- **Android (`Capacitor 9`):** بیلد خودکار امضاشده برای `arm64-v8a`، `armeabi-v7a`، `x86_64`، `universal` و `.aab`.
- **دسکتاپ (`Tauri 2.0`):** بیلد خودکار لینوکس (`x86_64` و `arm64`: `.AppImage` / `.deb` / `.rpm`)، ویندوز (`x64` و `arm64`: `.msi` / `.exe`) و مک (`arm64` و `x64`: `.dmg` **بدون امضا**).
- **iOS (`Capacitor 9`):** ساخت خودکار **`VoidCat-ios-unsigned.ipa`** (بدون امضا، مخصوص سایدلود).
- **وب‌اپ ایتا / تلگرام:** فاز جداگانهٔ بعدی.

---

## مشارکت، لایسنس و حمایت اختیاری

- **گزارش باگ و مشارکت:** [github.com/mbndCoder/VoidCat](https://github.com/mbndCoder/VoidCat)
- **لایسنس:** **GNU AGPL-3.0-or-later** ([LICENSE](LICENSE))؛ استفاده، تغییر و میزبانی آزاد است، اما هر نسخهٔ تغییریافته که توزیع یا به‌صورت سرویس وب ارائه شود باید کل سورس‌کدش تحت همین لایسنس باز منتشر گردد.
- **حمایت کاملاً اختیاری:** اگر VoidCat واقعاً به کارتان آمد، می‌توانید در صورت تمایل از دکمهٔ زیر یک قهوه مهمانم کنید. هیچ بخشی از اپ به آن وابسته نیست.

<p align="center">
  <a href="https://mbnd.ir/coffee">
    <img src="docs/assets/btn_coffee_fa.png" alt="یه قهوه مهمونم کن!" width="268" />
  </a>
</p>

</div>
