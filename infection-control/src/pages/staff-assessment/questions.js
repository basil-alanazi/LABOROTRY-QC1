// Staff knowledge assessment during IC rounds. The assessor asks the question
// out loud and marks the answer against "expect" (what a correct answer must
// include). Expected answers follow Rabia Hospital IPC policies (hand hygiene,
// blood/body fluid spill, sharps, waste, PPE, isolation, SSI, CAUTI/CLABSI/VAP,
// labor & delivery, NICU, OR, laboratory, housekeeping, dietary, CSSD).
// Each text is [English, Arabic].

const q = (id, text, expect) => ({ id, text, expect });

// Asked in every area.
const BASIC = [
  q("hh_moments", ["When must you clean your hands?", "متى لازم تنظف يديك؟"], [
    "The 5 moments: before touching a patient, before a clean/aseptic procedure, after body-fluid exposure risk, after touching a patient, after touching the patient's surroundings",
    "اللحظات الخمس: قبل لمس المريض، قبل أي إجراء نظيف/معقم، بعد احتمال التعرض لسوائل الجسم، بعد لمس المريض، بعد لمس محيط المريض",
  ]),
  q("hh_time", ["How long do you rub with alcohol hand rub, and how long for soap and water?", "كم مدة فرك اليدين بالكحول، وكم مدة الغسل بالماء والصابون؟"], [
    "Hand rub 20–30 seconds until dry; soap and water 40–60 seconds",
    "الكحول 20–30 ثانية لين تنشف، والماء والصابون 40–60 ثانية",
  ]),
  q("hh_soap", ["When must you use soap and water instead of hand rub?", "متى لازم تستخدم الماء والصابون بدل الكحول؟"], [
    "Hands visibly soiled, after the toilet, before eating, and with C. difficile / diarrhoea patients",
    "إذا اليدين متسخة بشكل واضح، بعد الحمام، قبل الأكل، ومع مرضى الإسهال / C. difficile",
  ]),
  q("needlestick", ["What do you do after a needlestick or sharp injury?", "وش تسوي إذا انوخزت بإبرة أو انجرحت بأداة حادة؟"], [
    "Let it bleed, wash with soap and running water (no scrubbing or squeezing), report immediately to the in-charge and Infection Control / employee health, fill an OVR, source and staff blood tests, PEP assessment",
    "يخليه ينزف، يغسل بالماء الجاري والصابون (بدون فرك أو عصر)، يبلّغ فورًا المسؤول ومكافحة العدوى / صحة الموظفين، يعبّي OVR، تحاليل للمصدر والموظف، وتقييم العلاج الوقائي",
  ]),
  q("waste", ["Which bag does infectious waste go in, and when is the bag or sharps box changed?", "النفايات المعدية بأي كيس؟ ومتى يتغير الكيس أو صندوق الأدوات الحادة؟"], [
    "Yellow bag for infectious waste, black for general; sharps in the sharps box; change at 3/4 full",
    "الكيس الأصفر للنفايات المعدية والأسود للعادية، والأدوات الحادة في صندوقها، ويتغير لما يمتلي 3/4",
  ]),
  q("ppe_order", ["What is the order for putting on and taking off PPE?", "وش ترتيب لبس وخلع الواقيات الشخصية (PPE)؟"], [
    "On: gown, mask, goggles/face shield, gloves. Off: gloves, goggles, gown, mask, then hand hygiene",
    "اللبس: الجاون، الكمام، النظارة/الواقي، القفاز. الخلع: القفاز، النظارة، الجاون، الكمام، ثم نظافة اليدين",
  ]),
];

// Asked in patient-care areas.
const CLINICAL = [
  q("spill_where", ["Where is the spill kit in your unit? Show me.", "وين السبيل كت في قسمك؟ ورّني."], [
    "Shows the spill kit location and it is complete (PPE, absorbent powder, scoop, yellow bag, chlorine tablets, wet floor sign)",
    "يورّي مكانه وهو كامل (واقيات، بودرة ماصة، مجرفة، كيس أصفر، أقراص كلور، لوحة أرضية مبللة)",
  ]),
  q("spill_small", ["How do you clean a small blood spill (smaller than your palm, under 20 ml)?", "كيف تنظف انسكاب دم صغير (أصغر من كف اليد، أقل من 20 مل)؟"], [
    "The nurse cleans it with detergent-disinfectant spray",
    "الممرض ينظفه ببخاخ المنظف المطهر",
  ]),
  q("spill_large", ["What are the steps for a large blood spill?", "وش خطوات تنظيف انسكاب دم كبير؟"], [
    "Restrict the area, contain the spill, call housekeeping; PPE and wet floor sign; remove sharps with a scoop; absorbent powder; into a yellow bag; chlorine tablet solution for 10 minutes; wipe and discard in yellow bag; hand hygiene; OVR to Infection Control",
    "يمنع المرور، يحصر الانسكاب، يتصل بالنظافة؛ واقيات ولوحة أرضية مبللة؛ يشيل الزجاج بالمجرفة؛ بودرة ماصة؛ في كيس أصفر؛ محلول أقراص الكلور 10 دقايق؛ يمسح ويرمي في كيس أصفر؛ نظافة اليدين؛ OVR لمكافحة العدوى",
  ]),
  q("fridge_range", ["What temperature should the medication / vaccine fridge be, and how is it checked?", "كم لازم تكون حرارة ثلاجة الأدوية / التطعيمات؟ وكيف تتابعها؟"], [
    "2–8 °C, recorded daily on the temperature chart",
    "من 2 إلى 8 °م، وتنسجل يوميًا في سجل الحرارة",
  ]),
  q("fridge_out", ["What do you do if the fridge temperature is out of range?", "وش تسوي إذا حرارة الثلاجة طلعت عن الحد؟"], [
    "Don't use the items; move them to a working fridge; inform the in-charge, pharmacy and maintenance; record the action on the chart",
    "ما يستخدم الأدوية؛ ينقلها لثلاجة شغالة؛ يبلّغ المسؤول والصيدلية والصيانة؛ ويكتب الإجراء في السجل",
  ]),
  q("sharps_rules", ["What are the rules for needles and the sharps box?", "وش قواعد الإبر وصندوق الأدوات الحادة؟"], [
    "Never recap (scoop method only if unavoidable); discard immediately at point of use; box closed and removed at 3/4 full",
    "ما يرجّع الغطاء أبدًا (بطريقة المجرفة إذا لازم)، يرميها فورًا مكان الاستخدام، والصندوق يتسكر ويتشال عند 3/4",
  ]),
  q("isolation", ["What PPE and room do contact, droplet and airborne precautions need?", "وش الواقيات والغرفة اللازمة لعزل التلامس والرذاذ والهواء؟"], [
    "Contact: gown and gloves. Droplet: surgical mask, single room or 1 m apart. Airborne: N95, negative pressure room with door closed",
    "التلامس: جاون وقفاز. الرذاذ: كمام جراحي وغرفة مفردة أو مسافة متر. الهوائي: N95 وغرفة ضغط سالب والباب مسكّر",
  ]),
  q("equipment", ["How is shared patient equipment cleaned?", "كيف تنظف الأجهزة المشتركة بين المرضى؟"], [
    "Wiped with the approved disinfectant between every patient (dedicated equipment for isolation patients)",
    "تنمسح بالمطهر المعتمد بين كل مريض والثاني (ومرضى العزل لهم أجهزة خاصة)",
  ]),
];

const WARD = [
  q("preop", ["How do you prepare a patient for surgery?", "كيف تجهز المريض للعملية؟"], [
    "Chlorhexidine bath before surgery; hair removed only if needed, with clippers (never a razor), just before surgery; remove jewellery and nail polish",
    "استحمام بالكلورهيكسيدين قبل العملية، إزالة الشعر فقط إذا لازم وبالماكينة (مو الموس) قبل العملية مباشرة، وشيل الإكسسوارات والمناكير",
  ]),
  q("prophylaxis", ["When is the surgical prophylactic antibiotic given, and for how long?", "متى ينعطى المضاد الوقائي للعملية؟ وكم مدته؟"], [
    "Within 60 minutes before incision (120 min for vancomycin / fluoroquinolones); stopped within 24 hours after surgery",
    "خلال 60 دقيقة قبل الشق (120 دقيقة للفانكومايسين والكينولونات)، ويوقف خلال 24 ساعة بعد العملية",
  ]),
  q("ssi_signs", ["What are the signs of a wound infection and what do you do?", "وش علامات التهاب الجرح؟ ووش تسوي؟"], [
    "Redness, swelling, pain, pus/discharge, wound opening, fever; inform the doctor and Infection Control, swab if ordered",
    "احمرار، تورم، ألم، صديد/إفرازات، انفتاح الجرح، حرارة؛ يبلّغ الطبيب ومكافحة العدوى، ومسحة إذا انطلبت",
  ]),
  q("dressing", ["How is a surgical wound dressed?", "كيف تغيّر ضماد الجرح؟"], [
    "Aseptic technique, hand hygiene and sterile gloves; keep the first dressing 24–48 h unless soaked",
    "بتقنية معقمة ونظافة اليدين وقفاز معقم، والضماد الأول يبقى 24–48 ساعة إلا إذا تبلل",
  ]),
  q("cauti", ["How do you care for a urinary catheter?", "كيف تعتني بالقسطرة البولية؟"], [
    "Closed system; bag below the bladder and off the floor; empty with a clean container; review the need daily and remove as soon as possible",
    "نظام مغلق، الكيس تحت مستوى المثانة وما يلمس الأرض، يفرغ بوعاء نظيف، وتنراجع الحاجة يوميًا وتنشال بأسرع وقت",
  ]),
  q("iv", ["How do you care for a peripheral IV line?", "كيف تعتني بالكانيولا الوريدية؟"], [
    "Label with date; check for phlebitis every shift; change no more often than every 72–96 hours or if there are signs of phlebitis",
    "يكتب التاريخ عليها، يفحص الالتهاب كل شفت، وتتغير مو أكثر من كل 72–96 ساعة أو إذا فيه علامات التهاب",
  ]),
];

const DELIVERY = [
  q("cs_prophylaxis", ["When is the prophylactic antibiotic given for a caesarean section?", "متى ينعطى المضاد الوقائي للقيصرية؟"], [
    "Within 60 minutes before skin incision",
    "خلال 60 دقيقة قبل شق الجلد",
  ]),
  q("ld_preop", ["How do you prepare a mother for caesarean section?", "كيف تجهز الأم للقيصرية؟"], [
    "Chlorhexidine skin prep; hair clipped only if needed (no razor); urinary catheter inserted aseptically",
    "تعقيم الجلد بالكلورهيكسيدين، الشعر بالماكينة فقط إذا لازم (مو الموس)، والقسطرة تنركب بطريقة معقمة",
  ]),
  q("ld_chickenpox", ["Where do you place a mother with chickenpox or measles, and who cares for her?", "وين تحط الأم المصابة بالجديري أو الحصبة؟ ومين يعتني فيها؟"], [
    "Single room with HEPA filter (airborne); only immune staff; protect the newborn; no child visitors",
    "غرفة مفردة بفلتر HEPA (عزل هوائي)، فقط الموظفين المحصنين، حماية المولود، وممنوع زيارة الأطفال",
  ]),
  q("ld_tb", ["Where do you place a mother with pulmonary TB?", "وين تحط الأم المصابة بالسل الرئوي؟"], [
    "Negative pressure room; if not available, single room with HEPA filter and door closed; staff wear N95",
    "غرفة ضغط سالب، وإذا ما فيه غرفة مفردة بفلتر HEPA والباب مسكّر، والموظفين يلبسون N95",
  ]),
  q("ld_exam", ["What precautions apply to vaginal examinations?", "وش الاحتياطات في الفحص المهبلي؟"], [
    "Keep the number of exams to a minimum, sterile gloves, aseptic technique",
    "أقل عدد ممكن من الفحوصات، قفاز معقم، وتقنية معقمة",
  ]),
];

const ICU = [
  q("vap", ["What is in the VAP prevention bundle?", "وش بنود باندل منع التهاب الرئة المرتبط بالتنفس الصناعي (VAP)؟"], [
    "Head of bed 30–45°, daily sedation hold and readiness-to-wean check, oral care with chlorhexidine, cuff pressure check, DVT and peptic ulcer prophylaxis",
    "رفع رأس السرير 30–45°، إيقاف التخدير يوميًا وتقييم الفطام، العناية بالفم بالكلورهيكسيدين، فحص ضغط الكفة، الوقاية من الجلطات وقرحة المعدة",
  ]),
  q("clabsi", ["How do you prevent central line infection?", "كيف تمنع التهاب القسطرة المركزية؟"], [
    "Insertion with maximal barrier and chlorhexidine; scrub the hub before access; clean dressing; review the need daily",
    "التركيب بحواجز كاملة وكلورهيكسيدين، تعقيم الفتحة قبل الاستخدام، ضماد نظيف، ومراجعة الحاجة يوميًا",
  ]),
  q("icu_cauti", ["How do you care for a urinary catheter?", "كيف تعتني بالقسطرة البولية؟"], [
    "Closed system; bag below the bladder and off the floor; review the need daily and remove as soon as possible",
    "نظام مغلق، الكيس تحت المثانة وما يلمس الأرض، وتنراجع الحاجة يوميًا وتنشال بأسرع وقت",
  ]),
  q("icu_mdro", ["What do you do for a patient with MRSA or another MDRO?", "وش تسوي لمريض عنده MRSA أو بكتيريا مقاومة؟"], [
    "Contact precautions, sign on the door, dedicated equipment, gown and gloves, hand hygiene, inform Infection Control",
    "عزل تلامسي، لوحة على الباب، أجهزة خاصة، جاون وقفاز، نظافة اليدين، وتبليغ مكافحة العدوى",
  ]),
];

const NICU = [
  q("milk", ["How long can expressed breast milk stay in the fridge?", "كم مدة حفظ حليب الأم المشفوط في الثلاجة؟"], [
    "Up to 72 hours at 4 °C or below, labelled with the baby's name, date and time",
    "حتى 72 ساعة على 4 °م أو أقل، ومكتوب عليه اسم الطفل والتاريخ والوقت",
  ]),
  q("nicu_clabsi", ["How do you prevent line infections in neonates?", "كيف تمنع التهاب القساطر عند حديثي الولادة؟"], [
    "Aseptic insertion, appropriate chlorhexidine skin antisepsis, scrub the hub before access, review the need daily",
    "تركيب معقم، تعقيم الجلد بالكلورهيكسيدين المناسب، تعقيم الفتحة قبل الاستخدام، ومراجعة الحاجة يوميًا",
  ]),
  q("nicu_visitors", ["What are the rules for parents and visitors entering the NICU?", "وش قواعد دخول الأهل والزوار للحضانة؟"], [
    "Hand hygiene before entering and before touching the baby; no visitors with fever, cough or rash; limited visitors",
    "نظافة اليدين قبل الدخول وقبل لمس الطفل، ممنوع اللي عنده حرارة أو كحة أو طفح، وعدد محدود",
  ]),
  q("nicu_equipment", ["How are incubators and baby equipment cleaned?", "كيف تنظف الحاضنات وأدوات الطفل؟"], [
    "Cleaned daily with the approved disinfectant while in use and terminally cleaned after discharge; equipment dedicated to each baby",
    "تنظف يوميًا بالمطهر المعتمد أثناء الاستخدام، وتنظيف نهائي بعد الخروج، وكل طفل له أدواته",
  ]),
];

const OR = [
  q("or_scrub", ["How do you do the surgical scrub / surgical hand rub?", "كيف تسوي الغسل الجراحي / الفرك الجراحي؟"], [
    "Remove jewellery, nails short; scrub hands and forearms (or surgical hand rub) for the recommended time before every case",
    "شيل الإكسسوارات والأظافر قصيرة، غسل اليدين والساعدين (أو الفرك الجراحي) للمدة المطلوبة قبل كل عملية",
  ]),
  q("or_hair", ["How is hair removed before surgery?", "كيف ينشال الشعر قبل العملية؟"], [
    "Only if needed, with clippers (never a razor), just before surgery; clipper handle wiped after each patient",
    "فقط إذا لازم، بالماكينة (مو الموس) قبل العملية مباشرة، ويد الماكينة تنمسح بعد كل مريض",
  ]),
  q("or_pressure", ["What pressure should the OR be, and why must doors stay closed?", "الغرفة لازم تكون بأي ضغط؟ وليش الأبواب لازم تبقى مسكّرة؟"], [
    "Positive pressure (minimum +2.5 Pa); doors closed and traffic limited to keep air clean",
    "ضغط موجب (أقل شي +2.5 باسكال)، والأبواب مسكّرة والحركة محدودة عشان الهواء يبقى نظيف",
  ]),
  q("or_cleaning", ["How is the OR cleaned between cases and at the end of the day?", "كيف تنظف غرفة العمليات بين العمليات وآخر اليوم؟"], [
    "Between cases: surfaces and equipment near the patient and visible soiling; end of day: terminal cleaning of the whole room",
    "بين العمليات: الأسطح والأجهزة القريبة من المريض وأي اتساخ، وآخر اليوم: تنظيف نهائي للغرفة كاملة",
  ]),
  q("or_prophylaxis", ["When is the prophylactic antibiotic given?", "متى ينعطى المضاد الوقائي؟"], [
    "Within 60 minutes before incision; redosed in long surgery or major blood loss",
    "خلال 60 دقيقة قبل الشق، ويتكرر في العمليات الطويلة أو النزيف الكبير",
  ]),
];

const ER = [
  q("er_screen", ["What do you do with a patient arriving with fever and cough?", "وش تسوي لمريض جاء عنده حرارة وكحة؟"], [
    "Mask the patient, separate at least 1 m or isolate, screen for MERS/COVID/TB, inform the doctor and Infection Control if suspected",
    "يلبّس المريض كمام، يبعده متر على الأقل أو يعزله، يسوي فرز لكورونا/ميرس/السل، ويبلّغ الطبيب ومكافحة العدوى إذا فيه اشتباه",
  ]),
  q("er_airborne", ["Where does a suspected TB, measles or chickenpox patient go?", "وين يروح مريض مشتبه بالسل أو الحصبة أو الجديري؟"], [
    "Negative pressure room with door closed; staff wear N95",
    "غرفة ضغط سالب والباب مسكّر، والموظفين يلبسون N95",
  ]),
  q("er_report", ["How do you report a communicable disease?", "كيف تبلّغ عن مرض معدي؟"], [
    "Inform Infection Control immediately and complete the notification as per the communicable disease reporting policy",
    "يبلّغ مكافحة العدوى فورًا ويعبّي نموذج التبليغ حسب سياسة التبليغ عن الأمراض المعدية",
  ]),
];

const OPD = [
  q("opd_etiquette", ["What do you do with a coughing patient in the waiting area?", "وش تسوي لمريض يكح في منطقة الانتظار؟"], [
    "Give a mask and tissues, seat at least 1 m apart, inform the nurse/doctor",
    "تعطيه كمام ومناديل، يجلس على بعد متر على الأقل، وتبلّغ الممرض/الطبيب",
  ]),
  q("opd_clean", ["What is cleaned between patients in the clinic?", "وش يتنظف بين كل مريض والثاني في العيادة؟"], [
    "Examination couch paper changed, couch and equipment that touched the patient wiped with disinfectant",
    "ورق سرير الفحص يتغير، والسرير والأجهزة اللي لمست المريض تنمسح بالمطهر",
  ]),
];

const LAB = [
  q("lab_fridge", ["What temperature are specimen and reagent fridges, and how is it checked?", "كم حرارة ثلاجة العينات والكواشف؟ وكيف تتابعها؟"], [
    "2–8 °C, monitored and recorded daily",
    "من 2 إلى 8 °م، وتتابع وتنسجل يوميًا",
  ]),
  q("lab_spill", ["How do you clean a specimen spill on the bench?", "كيف تنظف انسكاب عينة على الطاولة؟"], [
    "PPE, cover with absorbent material, apply chlorine disinfectant for the contact time, wipe, discard in yellow bag, report",
    "واقيات، يغطيه بمادة ماصة، يحط مطهر الكلور للمدة المطلوبة، يمسح، يرمي في كيس أصفر، ويبلّغ",
  ]),
  q("lab_centrifuge", ["What do you do if a tube breaks in the centrifuge?", "وش تسوي إذا انكسر أنبوب داخل جهاز الطرد المركزي؟"], [
    "Switch off and wait 30 minutes before opening, remove broken glass with forceps, disinfect the bowl and buckets",
    "يطفيه وينتظر 30 دقيقة قبل ما يفتحه، يشيل الزجاج بالملقط، ويعقم الوعاء والحوامل",
  ]),
  q("lab_bsc", ["When do you use the biosafety cabinet?", "متى تستخدم كابينة السلامة الحيوية؟"], [
    "For procedures that make aerosols and for suspected TB / high-risk specimens",
    "للإجراءات اللي يطلع منها رذاذ، وللعينات المشتبه فيها بالسل أو عالية الخطورة",
  ]),
];

const HOUSEKEEPING = [
  q("hk_dilution", ["What chlorine dilution do you use for general cleaning and for blood or isolation rooms?", "وش تخفيف الكلور للتنظيف العادي؟ ولغرف العزل أو الدم؟"], [
    "1:100 for general areas and toilets; 1:10 for blood spills and isolation rooms; contact time 5–10 minutes",
    "1:100 للأماكن العامة والحمامات، و1:10 لانسكاب الدم وغرف العزل، ومدة التلامس 5–10 دقايق",
  ]),
  q("hk_spill", ["What are the steps for cleaning a large blood spill?", "وش خطوات تنظيف انسكاب دم كبير؟"], [
    "Spill kit, PPE, wet floor sign; remove sharps with a scoop; absorbent powder; into a yellow bag; chlorine tablet solution for 10 minutes; wipe; discard all in yellow bag; hand hygiene",
    "السبيل كت، واقيات، لوحة أرضية مبللة؛ يشيل الزجاج بالمجرفة؛ بودرة ماصة؛ في كيس أصفر؛ محلول أقراص الكلور 10 دقايق؛ يمسح؛ يرمي كل شي في كيس أصفر؛ نظافة اليدين",
  ]),
  q("hk_order", ["In what order do you clean a room?", "بأي ترتيب تنظف الغرفة؟"], [
    "From clean to dirty and from top to bottom; the toilet last; separate cloths/mops for each area",
    "من النظيف للمتسخ ومن فوق لتحت، والحمام آخر شي، وكل منطقة لها فوط/مماسح خاصة",
  ]),
  q("hk_terminal", ["How do you do terminal cleaning of an isolation room?", "كيف تسوي التنظيف النهائي لغرفة العزل؟"], [
    "Wear the PPE on the door sign; remove curtains/linen; clean all surfaces with 1:10 chlorine; change mop heads and cloths after the room",
    "يلبس الواقيات المكتوبة على اللوحة، يشيل الستائر والمفارش، ينظف كل الأسطح بكلور 1:10، ويغيّر رؤوس المماسح والفوط بعد الغرفة",
  ]),
  q("hk_waste", ["When are waste bags removed and how are they handled?", "متى تنشال أكياس النفايات وكيف تتعامل معها؟"], [
    "At 3/4 full, tied, held away from the body, yellow and black never mixed, gloves then hand hygiene",
    "لما تمتلي 3/4، تنربط، تنمسك بعيد عن الجسم، الأصفر والأسود ما يختلطون، قفاز ثم نظافة اليدين",
  ]),
];

const DIETARY = [
  q("diet_fridge", ["What temperature are the food fridge and freezer?", "كم حرارة ثلاجة وفريزر الأكل؟"], [
    "Fridge 0–5 °C; freezer −18 °C or below; recorded daily",
    "الثلاجة 0–5 °م، والفريزر −18 °م أو أقل، وتنسجل يوميًا",
  ]),
  q("diet_hot", ["What is the safe temperature for cooking chicken and for hot holding?", "كم الحرارة الآمنة لطبخ الدجاج ولحفظ الأكل الحار؟"], [
    "Core 74 °C when cooking; hot holding 63 °C or above",
    "74 °م من الداخل عند الطبخ، والحفظ الحار 63 °م أو أكثر",
  ]),
  q("diet_cross", ["How do you prevent cross-contamination between raw and cooked food?", "كيف تمنع التلوث بين الأكل النيء والمطبوخ؟"], [
    "Separate boards and knives, raw food stored below ready-to-eat food, hand washing between tasks",
    "ألواح وسكاكين منفصلة، النيء تحت الجاهز في الثلاجة، وغسل اليدين بين الشغلات",
  ]),
  q("diet_ill", ["When must a food handler stop work?", "متى لازم متداول الغذاء يوقف شغل؟"], [
    "Diarrhoea or vomiting (back 48 hours after symptoms stop), jaundice, infected skin wounds — report to the supervisor",
    "إسهال أو استفراغ (يرجع بعد 48 ساعة من وقف الأعراض)، يرقان، جروح ملتهبة — ويبلّغ المشرف",
  ]),
];

const CSSD = [
  q("cssd_flow", ["What is the flow of instruments in CSSD?", "وش مسار الأدوات في التعقيم المركزي؟"], [
    "One way: dirty (receive, clean, decontaminate) → clean (inspect, pack) → sterile (sterilize, store, issue); never backwards",
    "اتجاه واحد: المتسخ (استلام، تنظيف، إزالة تلوث) ← النظيف (فحص، تغليف) ← المعقم (تعقيم، تخزين، صرف)، وما يرجع ورا",
  ]),
  q("cssd_indicators", ["How do you know a load is sterile?", "كيف تعرف إن الحمولة معقمة؟"], [
    "Physical (printout), chemical indicators (tape/strip in each pack) and biological indicator as scheduled; Bowie-Dick test daily",
    "المؤشرات الفيزيائية (الطباعة)، الكيميائية (شريط/مؤشر في كل باكيت) والبيولوجية حسب الجدول، واختبار Bowie-Dick يوميًا",
  ]),
  q("cssd_storage", ["How are sterile items stored?", "كيف تنحفظ الأدوات المعقمة؟"], [
    "Clean dry area, off the floor and away from sinks, first-in-first-out; any wet, torn or dropped pack is reprocessed",
    "مكان نظيف وناشف، مرتفع عن الأرض وبعيد عن المغاسل، الأقدم يطلع أول، وأي باكيت مبلول أو مقطوع أو طاح يتعقم من جديد",
  ]),
  q("cssd_recall", ["What do you do if a biological indicator is positive?", "وش تسوي إذا المؤشر البيولوجي طلع إيجابي؟"], [
    "Stop using the sterilizer, recall all items from that load and loads since the last negative test, inform the head and Infection Control",
    "يوقف استخدام الجهاز، يسترجع كل أدوات الحمولة والحمولات من آخر اختبار سلبي، ويبلّغ المسؤول ومكافحة العدوى",
  ]),
];

// Areas: question set + which employee departments belong to them (matched
// after lower-casing and dropping a "nurse" prefix).
export const AREAS = [
  { key: "male_ward", label: ["Male Ward", "الجناح الرجالي"], depts: ["male ward"], clinical: true, extra: WARD },
  { key: "female_ward", label: ["Female Ward", "الجناح النسائي"], depts: ["female ward"], clinical: true, extra: WARD },
  { key: "delivery", label: ["Delivery Room (DR)", "غرفة الولادة"], depts: ["dr", "delivery", "labor & delivery"], clinical: true, extra: DELIVERY },
  { key: "icu", label: ["ICU", "العناية المركزة"], depts: ["icu", "respiratory therapist"], clinical: true, extra: ICU },
  { key: "nicu", label: ["NICU", "الحضانة"], depts: ["nicu"], clinical: true, extra: NICU },
  { key: "or", label: ["Operating Room", "غرفة العمليات"], depts: ["or", "anesthesia", "odp"], clinical: true, extra: OR },
  { key: "er", label: ["Emergency", "الطوارئ"], depts: ["emergency", "er triage"], clinical: true, extra: ER },
  { key: "opd", label: ["OPD", "العيادات"], depts: ["opd"], clinical: true, extra: OPD },
  { key: "lab", label: ["Laboratory", "المختبر"], depts: ["lab"], clinical: false, extra: LAB },
  { key: "housekeeping", label: ["Housekeeping", "النظافة"], depts: ["house keeping", "laundry"], clinical: false, extra: HOUSEKEEPING },
  { key: "dietary", label: ["Dietary", "المطبخ"], depts: ["dietary"], clinical: false, extra: DIETARY },
  { key: "cssd", label: ["CSSD", "التعقيم المركزي"], depts: ["cssd"], clinical: false, extra: CSSD },
  { key: "other", label: ["Other department", "قسم آخر"], depts: [], clinical: false, extra: [] },
];

export const AREA_BY_KEY = Object.fromEntries(AREAS.map((a) => [a.key, a]));

export function questionsFor(areaKey) {
  const a = AREA_BY_KEY[areaKey];
  if (!a) return [];
  return [...BASIC, ...(a.clinical ? CLINICAL : []), ...a.extra];
}

export const normDept = (d) => String(d || "").trim().toLowerCase().replace(/^nurse\s*/, "").replace(/\s+/g, " ");

export function employeeInArea(emp, areaKey) {
  const a = AREA_BY_KEY[areaKey];
  return !!a && a.depts.includes(normDept(emp.department));
}

// Marks: correct 1, partly 0.5, wrong 0; "na" is left out.
export const MARKS = [
  { key: "correct", label: ["Correct", "صح"], value: 1, cls: "bg-emerald-600 text-white" },
  { key: "partial", label: ["Partly", "جزئي"], value: 0.5, cls: "bg-amber-500 text-white" },
  { key: "wrong", label: ["Wrong", "غلط"], value: 0, cls: "bg-red-600 text-white" },
  { key: "na", label: ["N/A", "لا ينطبق"], value: null, cls: "bg-slate-500 text-white" },
];
const MARK_VALUE = Object.fromEntries(MARKS.map((m) => [m.key, m.value]));

export function scoreOf(items) {
  let got = 0;
  let max = 0;
  for (const it of items || []) {
    const v = MARK_VALUE[it.mark];
    if (v == null) continue;
    got += v;
    max += 1;
  }
  return { got, max, pct: max ? Math.round((got / max) * 1000) / 10 : null };
}
