export interface GuideCopyItem {
  title: string;
  body: string;
}

const FA_COPY: Record<string, GuideCopyItem> = {
  // === AI GUIDE (31 single-control steps, Void's calm, candid, consistent voice) ===
  g_sz_lang: {
    title: 'انتخاب زبان',
    body: 'از همین‌جا زبان اپ رو عوض کن. هر زبانی که انتخاب کنی، کل رابط و جهت متن باهاش هماهنگ میشه.',
  },
  g_sz_theme: {
    title: 'تم صفحه',
    body: 'می‌تونی روی «خودکار» بمونی تا با دستگاهت هماهنگ باشه، یا دستی تیره و روشن رو انتخاب کنی.',
  },
  g_sz_start_ai: {
    title: 'شروع با هوش مصنوعی',
    body: 'این مسیر اصلی اپه. اگر کلید API داشته باشی یا روی سرور فعال باشه، وُید کارهات رو مرتب می‌کنه و باهات جلو میاد.',
  },
  g_sz_start_off: {
    title: 'ادامه آفلاین',
    body: 'وقتی اینترنت یا کلید API نداری، از اینجا مستقیم میری توی صف دستی. همه چیز فقط روی همین دستگاه می‌مونه.',
  },
  g_sz_settings: {
    title: 'تنظیمات مدل و کلید',
    body: 'قبل از شروع می‌تونی از اینجا نوع سرویس (Gemini، OpenAI، Claude یا سفارشی)، مدل و کلید API رو وارد و تست کنی.',
  },
  g_sz_privacy: {
    title: 'حریم خصوصی و قوانین',
    body: 'اینجا دقیق نوشته چه چیزی روی دستگاه می‌مونه، چه چیزی بیرون میره، مجوز متن‌باز چیه و لینک گیت‌هاب کجاست.',
  },
  g_dump_input: {
    title: 'کادر تخلیه ذهن',
    body: 'هر کاری تو سرته رو همون‌طور که هست بنویس: نه نیازی به ویرگول هست، نه قالب خاص. وُید خودش کارهای واقعی رو جدا می‌کنه.',
  },
  g_dump_mic: {
    title: 'دکمه میکروفون',
    body: 'اگر حوصله تایپ نداری بزن روش: اگه بسته صوتی آفلاین (tinyasr) دانلود شده باشه همه‌چیز بدون اینترنت روی همین دستگاه به متن تبدیل میشه، و اگر هنوز دانلود نکردی مستقیم می‌برتت به بخش دانلودش. (همیشه می‌تونی از دیکته کیبورد خود گوشی یا سیستم هم استفاده کنی.)',
  },
  g_dump_next: {
    title: 'ادامه به مرحله انرژی',
    body: 'وقتی کارت تموم شد این دکمه رو بزن تا بری سراغ ثبت انرژی الانت.',
  },
  g_bat_bar: {
    title: 'نوار انرژی فعلی',
    body: 'روراست مشخص کن الان چقدر انرژی داری. روی عددش هم می‌تونی بزنی و دقیق تایپش کنی. انرژی پایین یعنی قدم‌های سبک‌تر.',
  },
  g_bat_start: {
    title: 'شروع تمرکز',
    body: 'این دکمه که خورده میشه، وُید کارها رو می‌چینه و فقط یک کارت جلوت می‌ذاره تا شلوغ نشه.',
  },
  g_hud_settings: {
    title: 'تنظیمات (گوشه بالا)',
    body: 'همیشه از اینجا دسترسی داری به تنظیمات هوش مصنوعی، پومودورو کلاسیک یا هوشمند، صدا، قفل رمز، حافظه و بکاپ.',
  },
  g_hud_sleep: {
    title: 'خاموش / خواب (گوشه بالا)',
    body: 'هر وقت خواستی استراحت طولانی یا پایان روز بزنی، این دکمه صفحه چرت موقت و پایان روز رو باز می‌کنه.',
  },
  g_timer: {
    title: 'تایمر کار',
    body: 'روی همین عدد بزن تا شروع کنه یا مکث بده. تو حالت پومودورو کلاسیک معکوس می‌شماره و روی اندروید حتی با بستن برنامه، تایمر زنده در نوار اعلان باقی می‌مونه.',
  },
  g_card_edit: {
    title: 'ویرایش مستقیم کارت',
    body: 'روی این مداد کوچیک بزن تا بدون منوی اضافه، عنوان کارت، زمان تخمینی، عادی/حیاتی بودن یا یک یادداشت خطی زیرش رو عوض کنی.',
  },
  g_btn_done: {
    title: 'انجام شد',
    body: 'وقتی کار واقعاً تموم شد این دکمه رو بزن (یا کارت رو به راست بکش). اگه خیلی زودتر از زمان کار تیک بزنی، وُید صادقانه می‌پرسه واقعاً تموم شده یا نه.',
  },
  g_btn_shred: {
    title: 'خردکن',
    body: 'اگه کار گنده و سنگینه، بزن اینجا (یا به پایین بکش) تا بشکنه به قدم‌های ریزتر. قدم‌های ریز رو دوباره هم می‌تونی خرد کنی.',
  },
  g_btn_void: {
    title: 'سیاه‌چاله',
    body: 'کار بی‌ارزش یا اضافی رو از اینجا بنداز دور (یا به چپ بکش). اگه کارت «حیاتی» باشه، سیاه‌چاله پسش می‌زنه تا تصادفی پاک نشه.',
  },
  g_void_btn: {
    title: 'دکمه وُید (پایین صفحه)',
    body: 'هر تغییری تو برنامه‌ت افتاد (جابه‌جایی کار، تأخیر چندروزه، پیشنهاد کار بعدی بر اساس همین چت یا شروع چرت/خواب) بزن اینجا و راحت به وُید بگو.',
  },
  g_chat_input: {
    title: 'کادر گفت‌وگو با وُید',
    body: 'هر چیزی به زبان خودمونی بنویس؛ مثلا «این کار رو بنداز فردا ساعت ۵» یا «میخوام بخوابم». دیگه نیازی به فرم‌های خشک نیست.',
  },
  g_chat_mic: {
    title: 'ورودی صوتی داخل چت',
    body: 'با بسته صوتی آفلاین (tinyasr) مستقیم با صدا پیامت رو بنویس. اگر هنوز دانلود نشده باشه، با زدنش مستقیم به تنظیمات دانلود هدایت میشی. (دیکته کیبورد خود دستگاه هم همیشه در دسترسه.)',
  },
  g_chat_send: {
    title: 'دکمه ارسال',
    body: 'پیام رو می‌فرسته برای وُید تا بررسی کنه و اگه تغییری لازمه، دکمه یا اعمالش رو آماده کنه.',
  },
  g_tc_pure: {
    title: 'حالت متمرکز (ثبت صداقت)',
    body: 'وقتی بازه کار رو می‌بندی، اینجا روراست می‌گی چطور گذشت. اگه واقعاً متمرکز بودی، این گزینه رو بزن.',
  },
  g_tc_mixed: {
    title: 'حالت نصفه‌نیمه',
    body: 'بخشی از زمان کار رفت و بخشی هم حواست پرت شد؟ همینو بزن تا برآورد انرژی و استراحت واقع‌بینانه بمونه.',
  },
  g_tc_distract: {
    title: 'حالت حواس‌پرتی',
    body: 'اگه بیشتر وقت پرت شد، اینو انتخاب کن. اینجا استراحت تشویقی نمی‌گیری و با یک قدم ۲ دقیقه‌ای برمی‌گردی سر کار.',
  },
  g_tc_submit: {
    title: 'ثبت بازه',
    body: 'گزارش رو ذخیره می‌کنه تا زمان واقعی کارت و پیشنهاد استراحت درست محاسبه بشن.',
  },
  g_rest_timer: {
    title: 'تایمر استراحت',
    body: 'استراحتت معکوس می‌شماره. وقتی تموم شد تا ۲ دقیقه مهلت آرام داری قبل از اینکه بره توی اضافه استراحت.',
  },
  g_urge_timer: {
    title: 'وقفه عبور از تکانه',
    body: 'اگه وسط کار وسوسه اسکرول یا حواس‌پرتی گرفتی، این وقفه کوتاه اجازه میده موجش بالا بیاد و فروکش کنه بدون اینکه تسلیمش بشی.',
  },
  g_shut_nap: {
    title: 'چرت و توقف موقت',
    body: 'با این گزینه کارت فعلی و کل صف امروز دست‌نخورده می‌مونه. فقط یه توقف وسط روزه.',
  },
  g_shut_end: {
    title: 'پایان روز و خواب',
    body: 'کارهای حیاتی برای فردا پارک میشن، یه بازبینی کوتاه و صادقانه انجام میشه و یک ستاره تازه توی آسمان من ثبت میشه. اگه اپ بدون تایمر فعال تا روز بعد باز بمونه، روز جدید خودکار شروع میشه.',
  },
  g_sky: {
    title: 'آسمان من',
    body: 'هر روزی که می‌بندی یک ستاره اینجا روشن میشه. می‌تونی بالا و پایین بکشی و روی هر ستاره بزنی تا خلاصه همون روز رو بخونی یا ویرایش کنی.',
  },
  g_crit_shield: {
    title: 'محافظ کار حیاتی',
    body: 'کار حیاتی هیچ‌وقت تصادفی تو سیاه‌چاله گم نمیشه؛ برمی‌گرده و این نوار میاد بالا تا یا آگاهانه تأخیرش بدی یا با تایید کامل حذفش کنی.',
  },
  g_set_provider: {
    title: 'انتخاب سرویس هوش مصنوعی',
    body: 'از اینجا سرویس اصلی رو انتخاب می‌کنی: Gemini، سازگار با OpenAI، Anthropic Claude، مدل محلی یا سرویس سفارشی.',
  },
  g_set_baseurl: {
    title: 'آدرس سرور (Base URL)',
    body: 'اگه از سرویس سفارشی یا پروکسی خودت استفاده می‌کنی آدرسش رو اینجا می‌نویسی.',
  },
  g_set_model: {
    title: 'نام مدل',
    body: 'هر مدلی رو می‌تونی دستی تایپ کنی یا یکی از مدل‌های پیشنهادی بالا رو انتخاب کنی.',
  },
  g_set_ping: {
    title: 'تست اتصال',
    body: 'قبل از خروج از تنظیمات بزن روش تا مطمئن شی کلید و مدل واقعاً جواب میدن و پینگت چقدره.',
  },
  g_set_offline: {
    title: 'تغییر حالت آنلاین و آفلاین',
    body: 'هر وقت اینترنت نداشتی یا خواستی دستی کار کنی، از همین‌جا بین حالت هوش مصنوعی و حالت آفلاین جابه‌جا شو. کارهایت از بین نمیره.',
  },
  g_set_pomo: {
    title: 'پومودورو کلاسیک یا هوشمند',
    body: 'پیش‌فرض تایمر آرام و رو‌به‌بالاست. اگه پومودورو کلاسیک معکوس دوست داری این گزینه رو بزن و زمان کار و استراحت کوتاه و بلند رو تنظیم کن.',
  },
  g_set_stealth: {
    title: 'حالت تمرکز آرام',
    body: 'دکمه‌های فرعی رو پنهان می‌کنه و روی موبایل نوار وضعیت و دکمه‌های ناوبری رو هم تمام‌صفحه مخفی می‌کنه تا فقط کارت کار و سوایپ جلوی چشمت باشه.',
  },
  g_set_notif: {
    title: 'یادآور آماده‌باش',
    body: 'ساعت و دقیقه دلخواهت رو تنظیم کن تا اگه مدت زیادی سر نزنی اعلان کوتاه بیاد. تست اعلان فوریه و تو نوار بازشده آیکون رنگی برنامه رو نشون میده؛ هر وقت خواستی از تنظیمات گوشی یا مرورگر بی‌صداش کن.',
  },
  g_set_break_nudge: {
    title: 'اعلان پایان استراحت',
    body: 'وقتی تایمر استراحت یا پومودورو تموم بشه اعلان میده تا وسط استراحت گم نشی.',
  },
  g_set_sound: {
    title: 'صدای کوتاه لمسی',
    body: 'پیش‌فرض خاموشه. اگه دوست داری هنگام شروع تایمر، انجام کار یا خردکن صدای آروم بشنوی روشنش کن.',
  },
  g_set_voice_pack: {
    title: 'افزونه صوتی آفلاین (tinyasr)',
    body: 'اختیاریه؛ اگه دوست داری صدا بدون اینترنت و سرور تبدیل به متن بشه، بسته زبانت رو یک‌بار دانلود کن تا همیشه روی همین دستگاه بمونه.',
  },
  g_set_memory: {
    title: 'حافظه ماندگار وُید',
    body: 'هر چیزی که وُید درباره اهداف، پروژه‌ها و عادت‌های مهمت یاد می‌گیره اینجاست. هر زمان می‌تونی خودت ویرایش یا پاکش کنی.',
  },
  g_set_lang: {
    title: 'زبان برنامه',
    body: 'هر زمان خواستی زبان و جهت کل رابط رو از همین‌جا عوض کن.',
  },
  g_set_theme: {
    title: 'ظاهر و تم',
    body: 'می‌تونی روی خودکار دستگاه بمونی یا تم تیره و روشن رو دستی انتخاب کنی.',
  },
  g_set_uiscale: {
    title: 'اندازه متن',
    body: 'می‌تونی متن کل برنامه رو بین عادی، بزرگ و خیلی بزرگ تغییر بدی تا روی هر صفحه‌ای راحت خونده بشه.',
  },
  g_set_lock: {
    title: 'قفل حریم خصوصی و بیومتریک',
    body: 'برای قفل کردن برنامه رمز رو دو بار وارد کن تا اشتباهی ذخیره نشه؛ اگه دستگاهت پشتیبانی کنه اثر انگشت/چهره هم فعال میشه. چون رمز محلی و بدون سروره، دکمه فراموشی نداره؛ همیشه بکاپ JSON نگه دار.',
  },
  g_set_privacy: {
    title: 'حریم خصوصی، قوانین و گیت‌هاب',
    body: 'اینجا جزئیات کامل ذخیره محلی، مجوز متن‌باز AGPL-3.0 و لینک سورس‌کد گیت‌هاب رو می‌بینی.',
  },
  g_set_coffee: {
    title: 'یه قهوه مهمونم کن! (اختیاری)',
    body: 'این بخش کاملاً اختیاریه؛ هیچ قابلیت قفل‌شده یا اجباری وجود نداره. اگه هر وقت تو حالش بودی می‌تونی از همین‌جا یه قهوه مهمونم کنی.',
  },
  off_crit_shield: {
    title: 'محافظ کار حیاتی',
    body: 'توی حالت آفلاین هم کار حیاتی تصادفی پاک نمیشه و این نوار باز میشه تا آگاهانه تأخیرش بدی یا حذفش کنی.',
  },

  // === OFFLINE GUIDE (12 single-control steps) ===
  off_energy: {
    title: 'ثبت انرژی آفلاین',
    body: 'اگه خواستی می‌تونی سطح انرژی الان رو هم تنظیم کنی؛ اختیاریه و فقط برای دیدن وضعیت خودت اینجاست.',
  },
  off_settings: {
    title: 'تنظیمات از حالت آفلاین',
    body: 'از اینجا هر وقت کلید API یا اینترنت آماده شد می‌تونی تنظیمات هوش مصنوعی، پومودورو، صدا یا بکاپ JSON رو تغییر بدی.',
  },
  off_reconnect: {
    title: 'اتصال مجدد هوش مصنوعی',
    body: 'هر وقت نت وصل شد بزن روش؛ وُید تست اتصال می‌گیره و بدون گم شدن هیچ کار یا یادداشتی برمی‌گردی به حالت هوشمند.',
  },
  off_enter: {
    title: 'شروع تمرکز دستی',
    body: 'بعد از اینکه کارها رو دستی اضافه کردی، این دکمه صف رو باز می‌کنه و فقط یک کارت جلوت می‌ذاره.',
  },
  off_card_edit: {
    title: 'ویرایش مستقیم کارت',
    body: 'روی مداد گوشه کارت بزن تا عنوان، زمان تقریبی، حیاتی/عادی بودن یا یادداشت کوتاه زیرش رو مستقیم عوض کنی.',
  },
  off_card_done: {
    title: 'انجام شد',
    body: 'کار رو از صف میاره بیرون و میره سراغ بعدی. اگه اشتباهی خورد، بلافاصله دکمه «بازگشت» بالا میاد.',
  },
  off_card_void: {
    title: 'سیاه‌چاله',
    body: 'کار عادی رو حذف می‌کنه. کار حیاتی رو پس می‌زنه تا مجبور بشی آگاهانه تصمیم بگیری.',
  },
  off_void_btn: {
    title: 'دکمه ۴ ابزار دستی',
    body: 'توی حالت آفلاین این دکمه پایین دیگه چت نیست؛ مستقیم ۴ ابزار دستی کارت رو باز می‌کنه.',
  },
  off_tool_shred: {
    title: 'خردکن دستی',
    body: 'کارت فعلی رو خودت به ۱ تا ۳ قدم کوچیک‌تر و قابل‌شروع می‌شکنی.',
  },
  off_tool_add: {
    title: 'افزودن کار یا فکر جدید',
    body: 'یه کار جدید به صف اضافه می‌کنی یا اگه بخوای مستقیم می‌گذاریش روی کارت فعال.',
  },
  off_tool_defer: {
    title: 'تأخیر و زمان‌بندی کار',
    body: 'کارت رو بدون حذف به چند ساعت بعد یا بیداری بعدی منتقل می‌کنه.',
  },
  off_tool_urge: {
    title: 'وقفه عبور از تکانه',
    body: 'یک تایمر ۱ تا ۳۰ دقیقه‌ای برای رد کردن وسوسه یا حواس‌پرتی وسط کار.',
  },
};

const EN_COPY: Record<string, GuideCopyItem> = {
  g_sz_lang: {
    title: 'Language',
    body: 'Switch the app language here. Layout direction updates automatically to match.',
  },
  g_sz_theme: {
    title: 'Theme',
    body: 'Leave it on Auto to follow your device, or pick Dark or Light manually.',
  },
  g_sz_start_ai: {
    title: 'Start with AI',
    body: 'The main mode. With an API key (or configured server), Void sorts your tasks and stays in sync with you.',
  },
  g_sz_start_off: {
    title: 'Continue Offline',
    body: 'No internet or API key? Go straight into the manual queue. Everything stays on this device.',
  },
  g_sz_settings: {
    title: 'AI & Model Settings',
    body: 'Choose Gemini, OpenAI-compatible, Claude, or custom endpoints, enter your key, and test the connection.',
  },
  g_sz_privacy: {
    title: 'Privacy & Terms',
    body: 'See exactly what stays local, what leaves your device, the AGPL-3.0 license, and the GitHub link.',
  },
  g_dump_input: {
    title: 'Brain Dump Box',
    body: 'Write whatever is on your head in plain text. No commas or special format needed.',
  },
  g_dump_mic: {
    title: 'Voice Input Button',
    body: 'Tap to dictate completely offline using the tinyasr voice pack. If it is not downloaded yet, tapping takes you straight to the download card. (You can also use your phone or OS keyboard dictation anytime.)',
  },
  g_dump_next: {
    title: 'Continue to Energy',
    body: 'Moves on to set your current energy level before Void builds the queue.',
  },
  g_bat_bar: {
    title: 'Energy Bar',
    body: 'Set how much energy you actually have right now. Tap the percentage to type an exact number.',
  },
  g_bat_start: {
    title: 'Start Focus',
    body: 'Builds your queue and puts strictly ONE active card on screen.',
  },
  g_hud_settings: {
    title: 'Settings',
    body: 'Always reachable at the top corner for AI config, Pomodoro mode, sound, lock, memory, and backups.',
  },
  g_hud_sleep: {
    title: 'Sleep / End Day',
    body: 'Opens the choice between a temporary nap and closing the day.',
  },
  g_timer: {
    title: 'Work Timer',
    body: 'Tap the clock to start or pause. In Classic Pomodoro it counts down, and on Android a live timer stays visible in the notification shade while running.',
  },
  g_card_edit: {
    title: 'Inline Card Edit',
    body: 'Tap this pencil to change the title, minutes, priority, or add a short note directly on the card.',
  },
  g_btn_done: {
    title: 'Done',
    body: 'Marks the card complete (or swipe right). Finish far faster than the task length and Void asks plainly what happened.',
  },
  g_btn_shred: {
    title: 'Shred',
    body: 'Splits a heavy card into smaller sequential steps (or swipe down). Sub-steps can be shredded again.',
  },
  g_btn_void: {
    title: 'Black Hole',
    body: 'Drops low-value clutter (or swipe left). Critical cards bounce back so they never disappear by mistake.',
  },
  g_void_btn: {
    title: 'Void Button',
    body: 'Tap here to talk to Void: reschedule days ahead, ask for a next step grounded in this chat, or request sleep/nap.',
  },
  g_chat_input: {
    title: 'Chat Input',
    body: 'Type naturally in your own language (e.g. "move this to tomorrow 5pm" or "I want to sleep").',
  },
  g_chat_mic: {
    title: 'Chat Microphone',
    body: 'Dictate straight into the chat box using the offline tinyasr voice pack. If not installed yet, tapping jumps right to its download card. (Your device or keyboard voice typing always works too.)',
  },
  g_chat_send: {
    title: 'Send',
    body: 'Sends your message to Void so it can respond or apply the requested change.',
  },
  g_tc_pure: {
    title: 'Focused Block',
    body: 'Pick this when you actually stayed on the task without major drift.',
  },
  g_tc_mixed: {
    title: 'Mixed Block',
    body: 'Part work, part distraction. Keeps your effort and rest estimate honest.',
  },
  g_tc_distract: {
    title: 'Distracted Block',
    body: 'Skips break rewards and brings you back with a small 2-minute entry step.',
  },
  g_tc_submit: {
    title: 'Log Block',
    body: 'Saves the block so real work time and rest calibration stay accurate.',
  },
  g_rest_timer: {
    title: 'Rest Countdown',
    body: 'Counts down your break, followed by a quiet 2-minute return grace window.',
  },
  g_urge_timer: {
    title: 'Urge Wave Timer',
    body: 'A short waiting buffer so a distraction impulse can peak and fade without acting on it.',
  },
  g_shut_nap: {
    title: 'Temporary Nap',
    body: 'Pauses the session while keeping today’s active card and queue intact.',
  },
  g_shut_end: {
    title: 'End Day & Sleep',
    body: 'Parks Critical work for tomorrow, runs a short reflection, and adds a star to My Sky. If left open overnight without an active timer, a fresh day starts automatically.',
  },
  g_sky: {
    title: 'My Sky',
    body: 'Every closed day lights one star. Scroll and tap any star to read or edit its note.',
  },
  g_crit_shield: {
    title: 'Critical Guard Shield',
    body: 'Critical tasks never vanish by accident. The Black Hole pushes them back so you consciously defer or confirm removal.',
  },
  g_set_provider: {
    title: 'AI Provider',
    body: 'Choose Gemini, OpenAI-compatible, Anthropic Claude, Local LLM, or Custom HTTP.',
  },
  g_set_baseurl: {
    title: 'Base URL',
    body: 'Enter a custom endpoint or proxy URL if you use one.',
  },
  g_set_model: {
    title: 'Model ID',
    body: 'Type any model ID manually or pick one of the suggestions above.',
  },
  g_set_ping: {
    title: 'Test Connection',
    body: 'Run a live ping to confirm your API key, URL, model, and latency work before closing Settings.',
  },
  g_set_offline: {
    title: 'Online / Offline Mode',
    body: 'Switch between AI mode and manual Offline mode anytime right here. Your current tasks stay safe.',
  },
  g_set_pomo: {
    title: 'Smart vs Classic Pomodoro',
    body: 'Default counts calmly upward. Switch here for classic countdown Pomodoro with custom work and break lengths.',
  },
  g_set_stealth: {
    title: 'Stealth Focus Mode',
    body: 'Hides extra card buttons and enters true fullscreen on mobile (hiding status and navigation bars) so only the active card and swipes remain.',
  },
  g_set_notif: {
    title: 'Standby Reminder',
    body: 'Pick hours and minutes for a quiet reminder when you are away. Test notifications fire immediately with the full-color icon in the expanded shade; mute anytime in OS or browser settings.',
  },
  g_set_break_nudge: {
    title: 'Break End Notification',
    body: 'Alerts you when a rest break or Pomodoro block ends so you do not lose track.',
  },
  g_set_sound: {
    title: 'Subtle Sound Cues',
    body: 'Off by default. Toggle on for brief quiet chimes on timer, Done, Shred, and break end.',
  },
  g_set_voice_pack: {
    title: 'Offline Voice Plugin (tinyasr)',
    body: 'Optional. Download a language pack once to transcribe voice completely offline on this device.',
  },
  g_set_memory: {
    title: 'Living Void Memory',
    body: 'Everything durable Void learns about your goals, projects, and patterns lives here, editable or clearable anytime.',
  },
  g_set_lang: {
    title: 'Language',
    body: 'Change the interface language and text direction anytime here.',
  },
  g_set_theme: {
    title: 'Theme',
    body: 'Follow your device automatically or pick Dark / Light manually.',
  },
  g_set_uiscale: {
    title: 'Text Size',
    body: 'Switch the app text scale between Normal, Large, and Extra Large for comfortable reading on any screen.',
  },
  g_set_lock: {
    title: 'Privacy Lock & Biometrics',
    body: 'Enter your passcode twice so typos never lock you out, and optionally enable fingerprint/face unlock. Because locking is strictly local with no server, there is no password reset—keep a JSON backup.',
  },
  g_set_privacy: {
    title: 'Privacy, License & GitHub',
    body: 'Read exact local storage details, the AGPL-3.0 license, and open the GitHub repository.',
  },
  g_set_coffee: {
    title: 'Buy Me a Coffee (Optional)',
    body: 'Completely optional—nothing is locked or required. Whenever you feel like it, you can buy me a coffee right here.',
  },
  off_crit_shield: {
    title: 'Critical Guard Shield',
    body: 'Even offline, Critical tasks bounce back out of the Black Hole until you defer or confirm removal.',
  },
  off_energy: {
    title: 'Offline Energy Check',
    body: 'Optional gauge to note your energy level before starting manual focus.',
  },
  off_settings: {
    title: 'Settings',
    body: 'Configure an API key, Pomodoro mode, sound, passcode lock, or JSON backup anytime.',
  },
  off_reconnect: {
    title: 'Reconnect AI',
    body: 'Checks your connection and switches back to AI mode without losing any local tasks.',
  },
  off_enter: {
    title: 'Start Manual Focus',
    body: 'Opens single-card focus with the tasks you added manually.',
  },
  off_card_edit: {
    title: 'Inline Card Edit',
    body: 'Edit title, minutes, priority, or add a short note directly on the card.',
  },
  off_card_done: {
    title: 'Done',
    body: 'Completes the card and moves to the next one. Undo appears right away if tapped by mistake.',
  },
  off_card_void: {
    title: 'Black Hole',
    body: 'Removes normal tasks immediately; bounces Critical tasks back for conscious confirmation.',
  },
  off_void_btn: {
    title: '4 Direct Manual Tools',
    body: 'Offline, this button skips chat and opens four direct tools for the current card.',
  },
  off_tool_shred: {
    title: 'Manual Shred',
    body: 'Break the active card into 1 to 3 smaller steps yourself.',
  },
  off_tool_add: {
    title: 'Capture New Thought',
    body: 'Add a task to today’s queue or swap it straight onto the active card.',
  },
  off_tool_defer: {
    title: 'Defer Task',
    body: 'Push the card to later today or next wake-up without deleting it.',
  },
  off_tool_urge: {
    title: 'Urge Wave Pause',
    body: 'Start a 1–30 minute calm countdown to ride out an impulse.',
  },
};

const EXTRA_LOCALES_CACHE: Partial<Record<string, Record<string, GuideCopyItem>>> = {};

const EXTRA_LOCALE_LOADERS: Record<string, () => Promise<{ default: Record<string, GuideCopyItem> }>> = {
  ar: () => import('./guideLocales/ar'),
  es: () => import('./guideLocales/es'),
  fr: () => import('./guideLocales/fr'),
  de: () => import('./guideLocales/de'),
  tr: () => import('./guideLocales/tr'),
  ru: () => import('./guideLocales/ru'),
  zh: () => import('./guideLocales/zh'),
  ja: () => import('./guideLocales/ja'),
  ko: () => import('./guideLocales/ko'),
  pt: () => import('./guideLocales/pt'),
  hi: () => import('./guideLocales/hi'),
};

export async function loadGuideLocale(lang: string): Promise<void> {
  const base = (lang || 'en').toLowerCase().split('-')[0];
  if (base === 'fa' || base === 'en' || EXTRA_LOCALES_CACHE[base]) return;
  const loader = EXTRA_LOCALE_LOADERS[base];
  if (!loader) return;
  const mod = await loader();
  EXTRA_LOCALES_CACHE[base] = mod.default;
}

export const GUIDE_COPY_IDS: readonly string[] = Object.freeze(Object.keys(EN_COPY));

export function getGuideCopy(lang: string, id: string): GuideCopyItem {
  const base = (lang || 'en').toLowerCase().split('-')[0];
  if (base === 'fa') {
    return FA_COPY[id] ?? EN_COPY[id] ?? { title: id, body: '' };
  }
  const extra = EXTRA_LOCALES_CACHE[base];
  if (extra && extra[id]) {
    return extra[id];
  }
  return EN_COPY[id] ?? { title: id, body: '' };
}
