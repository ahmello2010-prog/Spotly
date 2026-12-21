/* ===== WHAT'S THE PLAN? — Egypt Governorates (27 Official) & Live OSM Areas ===== */
(() => {
  const AREAS_CACHE_KEY = "wtp_eg_areas_cache_v1";
  const AREAS_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 أيام
  const OVERPASS_TIMEOUT_MS = 10000;
  const OVERPASS_MIRRORS = [
    "https://overpass.openstreetmap.fr/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
    "https://overpass-api.de/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
  ];

  // جميع محافظات مصر الرسمية (27 محافظة — تشمل 6 أكتوبر/الشيخ زايد داخل الجيزة وحلوان داخل القاهرة)
  const GOVERNORATES = [
    {
      id: "cairo",
      name: "القاهرة",
      lat: 30.0444,
      lng: 31.2357,
      bbox: [29.82, 31.21, 30.22, 31.78],
      areas: [
        { id: "downtown-cairo", name: "وسط البلد", lat: 30.0444, lng: 31.2357 },
        { id: "zamalek", name: "الزمالك", lat: 30.0616, lng: 31.2194 },
        { id: "garden-city", name: "جاردن سيتي", lat: 30.0365, lng: 31.2314 },
        { id: "manial", name: "المنيل", lat: 30.0209, lng: 31.2266 },
        { id: "maadi", name: "المعادي", lat: 29.9614, lng: 31.2582 },
        { id: "zahraa-maadi", name: "زهراء المعادي", lat: 29.9652, lng: 31.3095 },
        { id: "degla-maadi", name: "دجلة المعادي", lat: 29.9577, lng: 31.2782 },
        { id: "nasr-city", name: "مدينة نصر", lat: 30.0561, lng: 31.3301 },
        { id: "heliopolis", name: "مصر الجديدة", lat: 30.091, lng: 31.3216 },
        { id: "korba", name: "الكوربة", lat: 30.0915, lng: 31.3245 },
        { id: "sheraton", name: "مساكن شيراتون", lat: 30.1045, lng: 31.3753 },
        { id: "nozha", name: "النزهة الجديدة", lat: 30.1189, lng: 31.3672 },
        { id: "new-cairo", name: "التجمع الخامس", lat: 30.0286, lng: 31.4079 },
        { id: "tagamoa-1", name: "التجمع الأول", lat: 30.0454, lng: 31.4488 },
        { id: "tagamoa-3", name: "التجمع الثالث", lat: 29.9922, lng: 31.4439 },
        { id: "rehab", name: "الرحاب", lat: 30.0598, lng: 31.4945 },
        { id: "madinaty", name: "مدينتي", lat: 30.0977, lng: 31.6305 },
        { id: "shorouk", name: "الشروق", lat: 30.1306, lng: 31.6119 },
        { id: "badr-city", name: "مدينة بدر", lat: 30.1355, lng: 31.7145 },
        { id: "new-capital", name: "العاصمة الإدارية", lat: 30.0131, lng: 31.7419 },
        { id: "mokattam", name: "المقطم", lat: 30.0167, lng: 31.2981 },
        { id: "katameya", name: "القطامية", lat: 29.9854, lng: 31.3688 },
        { id: "helwan", name: "حلوان", lat: 29.8414, lng: 31.3008 },
        { id: "15-may", name: "مدينة 15 مايو", lat: 29.8359, lng: 31.3458 },
        { id: "shoubra", name: "شبرا", lat: 30.0757, lng: 31.2454 },
        { id: "abbaseya", name: "العباسية", lat: 30.0685, lng: 31.2812 },
        { id: "hadayek-kobba", name: "حدائق القبة", lat: 30.0888, lng: 31.2869 },
        { id: "zaytoun", name: "الزيتون", lat: 30.1041, lng: 31.3055 },
        { id: "ain-shams", name: "عين شمس", lat: 30.1286, lng: 31.3189 },
        { id: "matareya", name: "المطرية", lat: 30.1213, lng: 31.314 },
        { id: "el-marg", name: "المرج", lat: 30.1558, lng: 31.3372 },
        { id: "el-salam", name: "مدينة السلام", lat: 30.1656, lng: 31.4044 },
        { id: "sayeda-zeinab", name: "السيدة زينب", lat: 30.0315, lng: 31.2389 },
        { id: "old-cairo", name: "مصر القديمة", lat: 30.0061, lng: 31.2298 },
        { id: "islamic-cairo", name: "الحسين وشارع المعز", lat: 30.0477, lng: 31.2624 },
        { id: "dar-el-salam", name: "دار السلام", lat: 29.9854, lng: 31.2422 },
        { id: "basateen", name: "البساتين", lat: 29.9866, lng: 31.275 },
        { id: "hadayek-maadi", name: "حدائق المعادي", lat: 29.9746, lng: 31.2496 },
      ],
    },
    {
      id: "giza",
      name: "الجيزة",
      lat: 30.0131,
      lng: 31.2089,
      bbox: [29.55, 30.78, 30.22, 31.23],
      areas: [
        { id: "hadayek-october", name: "حدائق أكتوبر", lat: 29.935812, lng: 31.046938 },
        { id: "6-october", name: "مدينة 6 أكتوبر", lat: 29.9721, lng: 31.0177 },
        { id: "new-october", name: "أكتوبر الجديدة", lat: 29.8825, lng: 30.8975 },
        { id: "sheikh-zayed", name: "الشيخ زايد", lat: 30.0365, lng: 31.0081 },
        { id: "dokki", name: "الدقي", lat: 30.0385, lng: 31.2122 },
        { id: "mohandessin", name: "المهندسين", lat: 30.0566, lng: 31.2001 },
        { id: "agouza", name: "العجوزة", lat: 30.0537, lng: 31.214 },
        { id: "giza-square", name: "ميدان الجيزة", lat: 30.0131, lng: 31.2089 },
        { id: "haram", name: "الهرم", lat: 29.9922, lng: 31.1613 },
        { id: "faisal", name: "فيصل", lat: 30.0082, lng: 31.1695 },
        { id: "hadayek-ahram", name: "حدائق الأهرام", lat: 29.9776, lng: 31.1066 },
        { id: "nazlet-semman", name: "نزلة السمان (الأهرامات)", lat: 29.9753, lng: 31.1424 },
        { id: "imbaba", name: "إمبابة", lat: 30.0752, lng: 31.2081 },
        { id: "kit-kat", name: "الكيت كات", lat: 30.0683, lng: 31.2111 },
        { id: "boulaq-dakrour", name: "بولاق الدكرور", lat: 30.0352, lng: 31.182 },
        { id: "omraniya", name: "العمرانية", lat: 29.9964, lng: 31.1966 },
        { id: "warraq", name: "الوراق", lat: 30.1011, lng: 31.2114 },
        { id: "moneeb", name: "المنيب", lat: 29.9814, lng: 31.2121 },
        { id: "hawamdeya", name: "الحوامدية", lat: 29.8972, lng: 31.2589 },
        { id: "badrasheen", name: "البدرشين", lat: 29.8492, lng: 31.2683 },
        { id: "kirdasa", name: "كرداسة", lat: 30.0319, lng: 31.1097 },
        { id: "awsim", name: "أوسيم", lat: 30.1231, lng: 31.1353 },
        { id: "ayat", name: "العياط", lat: 29.6197, lng: 31.2575 },
        { id: "saf", name: "الصف", lat: 29.5647, lng: 31.2814 },
        { id: "atfih", name: "أطفيح", lat: 29.4167, lng: 31.25 },
        { id: "manshaat-qanater", name: "منشأة القناطر", lat: 30.1897, lng: 31.1047 },
        { id: "bahariya-oasis", name: "الواحات البحرية", lat: 28.3489, lng: 28.8644 },
      ],
    },
    {
      id: "alexandria",
      name: "الإسكندرية",
      lat: 31.2001,
      lng: 29.9187,
      bbox: [30.85, 29.55, 31.34, 30.12],
      areas: [
        { id: "alex-mahatet-raml", name: "محطة الرمل", lat: 31.2001, lng: 29.9022 },
        { id: "alex-mansheya", name: "المنشية", lat: 31.1992, lng: 29.8919 },
        { id: "alex-bahary", name: "بحري والأنفوشي", lat: 31.2089, lng: 29.8825 },
        { id: "alex-smouha", name: "سموحة", lat: 31.2156, lng: 29.9553 },
        { id: "alex-stanley", name: "ستانلي", lat: 31.2355, lng: 29.949 },
        { id: "alex-gleem", name: "جليم", lat: 31.2427, lng: 29.9585 },
        { id: "alex-roushdy", name: "رشدي", lat: 31.2314, lng: 29.9508 },
        { id: "alex-san-stefano", name: "سان ستيفانو", lat: 31.2456, lng: 29.9665 },
        { id: "alex-sidi-gaber", name: "سيدي جابر", lat: 31.2248, lng: 29.9442 },
        { id: "alex-sporting", name: "سبورتنج", lat: 31.2145, lng: 29.9344 },
        { id: "alex-camp-caesar", name: "كامب شيزار", lat: 31.2116, lng: 29.9203 },
        { id: "alex-ibrahimeya", name: "الإبراهيمية", lat: 31.2131, lng: 29.9277 },
        { id: "alex-loran", name: "لوران", lat: 31.2489, lng: 29.9742 },
        { id: "alex-miami", name: "ميامي", lat: 31.2683, lng: 29.9921 },
        { id: "alex-sidi-bishr", name: "سيدي بشر", lat: 31.2634, lng: 29.9885 },
        { id: "alex-mandara", name: "المندرة", lat: 31.2784, lng: 30.0112 },
        { id: "alex-montaza", name: "المنتزه", lat: 31.2886, lng: 30.0169 },
        { id: "alex-maamoura", name: "المعمورة", lat: 31.2923, lng: 30.0258 },
        { id: "alex-abu-qir", name: "أبو قير", lat: 31.3204, lng: 30.0638 },
        { id: "alex-agami", name: "العجمي", lat: 31.1167, lng: 29.7833 },
        { id: "alex-amreya", name: "العامرية", lat: 31.0124, lng: 29.7966 },
        { id: "alex-borg-arab", name: "برج العرب", lat: 30.9038, lng: 29.5553 },
        { id: "alex-moharam-bek", name: "محرم بك", lat: 31.1873, lng: 29.9207 },
      ],
    },
    {
      id: "qalyubia",
      name: "القليوبية",
      lat: 30.4591,
      lng: 31.1786,
      bbox: [30.1, 31.08, 30.58, 31.52],
      areas: [
        { id: "banha", name: "بنها", lat: 30.4591, lng: 31.1786 },
        { id: "obour", name: "مدينة العبور", lat: 30.2286, lng: 31.4792 },
        { id: "shubra-kheima", name: "شبرا الخيمة", lat: 30.1286, lng: 31.2422 },
        { id: "qalyub", name: "قليوب", lat: 30.1792, lng: 31.2056 },
        { id: "qanater", name: "القناطر الخيرية", lat: 30.1939, lng: 31.1325 },
        { id: "khanka", name: "الخانكة", lat: 30.2106, lng: 31.3672 },
        { id: "khosos", name: "الخصوص", lat: 30.1583, lng: 31.3125 },
        { id: "shibin-qanater", name: "شبين القناطر", lat: 30.3128, lng: 31.3206 },
        { id: "toukh", name: "طوخ", lat: 30.3547, lng: 31.2014 },
        { id: "qaha", name: "قها", lat: 30.2839, lng: 31.1997 },
        { id: "kafr-shokr", name: "كفر شكر", lat: 30.5453, lng: 31.2586 },
      ],
    },
    {
      id: "dakahlia",
      name: "الدقهلية",
      lat: 31.0409,
      lng: 31.3785,
      bbox: [30.65, 31.15, 31.55, 32.1],
      areas: [
        { id: "mansoura", name: "المنصورة", lat: 31.0409, lng: 31.3785 },
        { id: "new-mansoura", name: "المنصورة الجديدة", lat: 31.4342, lng: 31.4258 },
        { id: "talkha", name: "طلخا", lat: 31.0539, lng: 31.3778 },
        { id: "mit-ghamr", name: "ميت غمر", lat: 30.7167, lng: 31.2597 },
        { id: "sinbillawin", name: "السنبلاوين", lat: 30.8833, lng: 31.4667 },
        { id: "belqas", name: "بلقاس", lat: 31.2144, lng: 31.3583 },
        { id: "gamasa", name: "جمصة", lat: 31.4439, lng: 31.5311 },
        { id: "dikirnis", name: "دكرنس", lat: 31.0897, lng: 31.5947 },
        { id: "manzala", name: "المنزلة", lat: 31.1586, lng: 31.9369 },
        { id: "mataria-dk", name: "المطرية (دقهلية)", lat: 31.1828, lng: 32.0311 },
        { id: "shirbin", name: "شربين", lat: 31.1967, lng: 31.5244 },
        { id: "aga", name: "أجا", lat: 30.9417, lng: 31.2906 },
        { id: "minyat-nasr", name: "منية النصر", lat: 31.1244, lng: 31.6461 },
        { id: "nabaruh", name: "نبروه", lat: 31.1061, lng: 31.3008 },
      ],
    },
    {
      id: "sharqia",
      name: "الشرقية",
      lat: 30.5877,
      lng: 31.502,
      bbox: [30.22, 31.25, 31.05, 32.15],
      areas: [
        { id: "zagazig", name: "الزقازيق", lat: 30.5877, lng: 31.502 },
        { id: "10-ramadan", name: "العاشر من رمضان", lat: 30.2965, lng: 31.7418 },
        { id: "bilbeis", name: "بلبيس", lat: 30.4203, lng: 31.5622 },
        { id: "minya-qamh", name: "منيا القمح", lat: 30.5147, lng: 31.3472 },
        { id: "abu-hammad", name: "أبو حماد", lat: 30.5342, lng: 31.6631 },
        { id: "faqous", name: "فاقوس", lat: 30.7289, lng: 31.8017 },
        { id: "salhiya-new", name: "الصالحية الجديدة", lat: 30.6344, lng: 31.9589 },
        { id: "hihya", name: "ههيا", lat: 30.6683, lng: 31.5914 },
        { id: "abu-kabir", name: "أبو كبير", lat: 30.7253, lng: 31.6714 },
        { id: "kafr-saqr", name: "كفر صقر", lat: 30.7994, lng: 31.6281 },
        { id: "husseiniya", name: "الحسينية", lat: 30.8617, lng: 31.9183 },
        { id: "diarb-negm", name: "ديرب نجم", lat: 30.7525, lng: 31.4439 },
        { id: "mashtool-souq", name: "مشتول السوق", lat: 30.3547, lng: 31.3758 },
        { id: "qenayat", name: "القنايات", lat: 30.6197, lng: 31.4594 },
      ],
    },
    {
      id: "gharbia",
      name: "الغربية",
      lat: 30.7865,
      lng: 31.0004,
      bbox: [30.6, 30.78, 31.12, 31.3],
      areas: [
        { id: "tanta", name: "طنطا", lat: 30.7865, lng: 31.0004 },
        { id: "mahalla", name: "المحلة الكبرى", lat: 30.9706, lng: 31.1669 },
        { id: "kafr-zayat", name: "كفر الزيات", lat: 30.8247, lng: 30.8181 },
        { id: "zefta", name: "زفتى", lat: 30.7142, lng: 31.2442 },
        { id: "santa", name: "السنطة", lat: 30.7478, lng: 31.1272 },
        { id: "samanoud", name: "سمنود", lat: 30.9617, lng: 31.2403 },
        { id: "basyoun", name: "بسيون", lat: 30.9417, lng: 30.8128 },
        { id: "qotour", name: "قطور", lat: 30.9669, lng: 30.9553 },
      ],
    },
    {
      id: "monufia",
      name: "المنوفية",
      lat: 30.5591,
      lng: 31.0119,
      bbox: [30.22, 30.45, 30.72, 31.2],
      areas: [
        { id: "shibin-kom", name: "شبين الكوم", lat: 30.5591, lng: 31.0119 },
        { id: "sadat-city", name: "مدينة السادات", lat: 30.3692, lng: 30.5172 },
        { id: "menouf", name: "منوف", lat: 30.4664, lng: 30.9319 },
        { id: "ashmoun", name: "أشمون", lat: 30.2969, lng: 30.9772 },
        { id: "quesna", name: "قويسنا", lat: 30.5628, lng: 31.1489 },
        { id: "bagour", name: "الباجور", lat: 30.4281, lng: 31.0358 },
        { id: "tala", name: "تلا", lat: 30.6803, lng: 30.9428 },
        { id: "birket-sab", name: "بركة السبع", lat: 30.6358, lng: 31.0778 },
        { id: "shohada", name: "الشهداء", lat: 30.5961, lng: 30.8989 },
        { id: "sers-lyan", name: "سرس الليان", lat: 30.4439, lng: 30.9675 },
      ],
    },
    {
      id: "beheira",
      name: "البحيرة",
      lat: 31.0341,
      lng: 30.4682,
      bbox: [30.18, 29.85, 31.48, 30.85],
      areas: [
        { id: "damanhour", name: "دمنهور", lat: 31.0341, lng: 30.4682 },
        { id: "kafr-dawar", name: "كفر الدوار", lat: 31.1342, lng: 30.1297 },
        { id: "rashid", name: "رشيد", lat: 31.4044, lng: 30.4164 },
        { id: "idku", name: "إدكو", lat: 31.3072, lng: 30.2981 },
        { id: "abu-homs", name: "أبو حمص", lat: 31.0964, lng: 30.3125 },
        { id: "kom-hamada", name: "كوم حمادة", lat: 30.7617, lng: 30.6975 },
        { id: "itay-baroud", name: "إيتاي البارود", lat: 30.8856, lng: 30.6611 },
        { id: "delengat", name: "الدلنجات", lat: 30.8264, lng: 30.5381 },
        { id: "hosh-eissa", name: "حوش عيسى", lat: 30.9136, lng: 30.2892 },
        { id: "nubaria", name: "النوبارية الجديدة", lat: 30.6739, lng: 30.0686 },
        { id: "wadi-natrun", name: "وادي النطرون", lat: 30.3789, lng: 30.3519 },
        { id: "mahmoudiya", name: "المحمودية", lat: 31.1853, lng: 30.525 },
        { id: "shobrakheit", name: "شبراخيت", lat: 31.0289, lng: 30.7136 },
        { id: "badr-bh", name: "مركز بدر", lat: 30.5778, lng: 30.7111 },
      ],
    },
    {
      id: "kafr-el-sheikh",
      name: "كفر الشيخ",
      lat: 31.1107,
      lng: 30.9388,
      bbox: [30.98, 30.48, 31.6, 31.28],
      areas: [
        { id: "kfs-city", name: "مدينة كفر الشيخ", lat: 31.1107, lng: 30.9388 },
        { id: "desouk", name: "دسوق", lat: 31.1325, lng: 30.6478 },
        { id: "baltim", name: "بلطيم ومصيف بلطيم", lat: 31.5539, lng: 31.0933 },
        { id: "fowa", name: "فوه", lat: 31.2036, lng: 30.5494 },
        { id: "metoubes", name: "مطوبس", lat: 31.2928, lng: 30.5247 },
        { id: "hamoul", name: "الحامول", lat: 31.3097, lng: 31.1475 },
        { id: "bella", name: "بيلا", lat: 31.1753, lng: 31.2211 },
        { id: "sidi-salem", name: "سيدي سالم", lat: 31.2711, lng: 30.7867 },
        { id: "qallin", name: "قلين", lat: 31.0456, lng: 30.8558 },
        { id: "riyadh-kfs", name: "الرياض", lat: 31.2389, lng: 30.9469 },
      ],
    },
    {
      id: "damietta",
      name: "دمياط",
      lat: 31.4165,
      lng: 31.8133,
      bbox: [31.24, 31.58, 31.56, 32.02],
      areas: [
        { id: "damietta-city", name: "مدينة دمياط", lat: 31.4165, lng: 31.8133 },
        { id: "ras-bar", name: "رأس البر", lat: 31.515, lng: 31.8358 },
        { id: "new-damietta", name: "دمياط الجديدة", lat: 31.4439, lng: 31.6761 },
        { id: "izbat-burj", name: "عزبة البرج", lat: 31.5081, lng: 31.8483 },
        { id: "faraskour", name: "فارسكور", lat: 31.3292, lng: 31.715 },
        { id: "zarqa", name: "الزرقا", lat: 31.2097, lng: 31.6358 },
        { id: "kafr-saad", name: "كفر سعد", lat: 31.3564, lng: 31.6889 },
        { id: "kafr-batikh", name: "كفر البطيخ", lat: 31.4044, lng: 31.7375 },
      ],
    },
    {
      id: "port-said",
      name: "بورسعيد",
      lat: 31.2653,
      lng: 32.3019,
      bbox: [31.1, 32.18, 31.3, 32.42],
      areas: [
        { id: "ps-sharq", name: "حي الشرق", lat: 31.2653, lng: 32.3019 },
        { id: "port-fouad", name: "بورفؤاد", lat: 31.2469, lng: 32.3228 },
        { id: "ps-arab", name: "حي العرب", lat: 31.2614, lng: 32.2908 },
        { id: "ps-manakh", name: "حي المناخ", lat: 31.2647, lng: 32.275 },
        { id: "ps-zohour", name: "حي الزهور", lat: 31.2478, lng: 32.2681 },
        { id: "ps-dawahy", name: "حي الضواحي", lat: 31.245, lng: 32.2889 },
        { id: "ps-garb", name: "حي غرب", lat: 31.2689, lng: 32.2389 },
      ],
    },
    {
      id: "ismailia",
      name: "الإسماعيلية",
      lat: 30.5965,
      lng: 32.2715,
      bbox: [30.28, 31.82, 30.98, 32.55],
      areas: [
        { id: "ismailia-city", name: "مدينة الإسماعيلية", lat: 30.5965, lng: 32.2715 },
        { id: "fayed", name: "فايد", lat: 30.3269, lng: 32.3025 },
        { id: "qantara-west", name: "القنطرة غرب", lat: 30.8511, lng: 32.3044 },
        { id: "qantara-east", name: "القنطرة شرق", lat: 30.8536, lng: 32.3189 },
        { id: "tell-el-kebir", name: "التل الكبير", lat: 30.5536, lng: 31.7872 },
        { id: "qassasin", name: "القصاصين", lat: 30.5625, lng: 31.9383 },
        { id: "abu-suweir", name: "أبو صوير", lat: 30.5667, lng: 32.1044 },
      ],
    },
    {
      id: "suez",
      name: "السويس",
      lat: 29.9668,
      lng: 32.5498,
      bbox: [29.4, 32.25, 30.2, 32.65],
      areas: [
        { id: "suez-city", name: "حي السويس", lat: 29.9668, lng: 32.5498 },
        { id: "arbaeen", name: "الأربعين", lat: 29.9739, lng: 32.5319 },
        { id: "faisal-suez", name: "حي فيصل", lat: 29.9922, lng: 32.5236 },
        { id: "port-tawfiq", name: "بورتوفيق", lat: 29.9417, lng: 32.5594 },
        { id: "ataqa", name: "عتاقة", lat: 29.9722, lng: 32.4561 },
        { id: "ain-sokhna", name: "العين السخنة", lat: 29.6002, lng: 32.3167 },
        { id: "ganayen", name: "الجناين", lat: 30.0319, lng: 32.5472 },
      ],
    },
    {
      id: "fayoum",
      name: "الفيوم",
      lat: 29.3084,
      lng: 30.8428,
      bbox: [29.02, 30.28, 29.62, 31.12],
      areas: [
        { id: "fayoum-city", name: "مدينة الفيوم", lat: 29.3084, lng: 30.8428 },
        { id: "tunis-village", name: "قرية تونس", lat: 29.4067, lng: 30.4911 },
        { id: "wadi-rayan", name: "وادي الريان", lat: 29.2167, lng: 30.4008 },
        { id: "qarun-lake", name: "بحيرة قارون", lat: 29.4761, lng: 30.6378 },
        { id: "sinnuris", name: "سنورس", lat: 29.4086, lng: 30.8644 },
        { id: "ibshway", name: "إبشواي", lat: 29.3592, lng: 30.6819 },
        { id: "tamiya", name: "طامية", lat: 29.4783, lng: 30.9614 },
        { id: "itsa", name: "إطسا", lat: 29.2367, lng: 30.7908 },
        { id: "youssef-seddik", name: "يوسف الصديق", lat: 29.3739, lng: 30.5625 },
      ],
    },
    {
      id: "beni-suef",
      name: "بني سويف",
      lat: 29.0661,
      lng: 31.0994,
      bbox: [28.72, 30.75, 29.38, 31.38],
      areas: [
        { id: "beni-suef-city", name: "مدينة بني سويف", lat: 29.0661, lng: 31.0994 },
        { id: "new-beni-suef", name: "بني سويف الجديدة", lat: 29.0358, lng: 31.1489 },
        { id: "wasta", name: "الواسطى", lat: 29.3378, lng: 31.2056 },
        { id: "nasser-bs", name: "ناصر", lat: 29.1558, lng: 31.1328 },
        { id: "beba", name: "ببا", lat: 28.9261, lng: 30.9853 },
        { id: "fashn", name: "الفشن", lat: 28.8236, lng: 30.9003 },
        { id: "ihnasia", name: "إهناسيا", lat: 29.0853, lng: 30.9356 },
        { id: "sumusta", name: "سمسطا", lat: 28.9183, lng: 30.8542 },
      ],
    },
    {
      id: "minya",
      name: "المنيا",
      lat: 28.1099,
      lng: 30.7503,
      bbox: [27.6, 30.5, 28.72, 31.08],
      areas: [
        { id: "minya-city", name: "مدينة المنيا", lat: 28.1099, lng: 30.7503 },
        { id: "new-minya", name: "المنيا الجديدة", lat: 28.0819, lng: 30.8186 },
        { id: "mallawi", name: "ملوي", lat: 27.7314, lng: 30.8417 },
        { id: "samalut", name: "سمالوط", lat: 28.3119, lng: 30.7103 },
        { id: "maghagha", name: "مغاغة", lat: 28.6478, lng: 30.8422 },
        { id: "beni-mazar", name: "بني مزار", lat: 28.4967, lng: 30.8003 },
        { id: "matay", name: "مطاي", lat: 28.4192, lng: 30.7792 },
        { id: "abu-qurqas", name: "أبو قرقاص", lat: 27.9308, lng: 30.8389 },
        { id: "deir-mawas", name: "دير مواس", lat: 27.6414, lng: 30.8511 },
      ],
    },
    {
      id: "asyut",
      name: "أسيوط",
      lat: 27.1809,
      lng: 31.1837,
      bbox: [26.82, 30.72, 27.62, 31.55],
      areas: [
        { id: "asyut-city", name: "مدينة أسيوط", lat: 27.1809, lng: 31.1837 },
        { id: "new-asyut", name: "أسيوط الجديدة", lat: 27.2742, lng: 31.2819 },
        { id: "manfalut", name: "منفلوط", lat: 27.3117, lng: 30.97 },
        { id: "dairut", name: "ديروط", lat: 27.5567, lng: 30.8089 },
        { id: "qusiya", name: "القوصية", lat: 27.4419, lng: 30.8189 },
        { id: "abnoub", name: "أبنوب", lat: 27.2703, lng: 31.1506 },
        { id: "abu-tig", name: "أبو تيج", lat: 27.0439, lng: 31.3183 },
        { id: "el-badari", name: "البداري", lat: 26.9936, lng: 31.4153 },
        { id: "sidfa", name: "صدفا", lat: 26.9531, lng: 31.3706 },
      ],
    },
    {
      id: "sohag",
      name: "سوهاج",
      lat: 26.5569,
      lng: 31.6948,
      bbox: [26.15, 31.4, 26.95, 32.05],
      areas: [
        { id: "sohag-city", name: "مدينة سوهاج", lat: 26.5569, lng: 31.6948 },
        { id: "new-sohag", name: "سوهاج الجديدة", lat: 26.4478, lng: 31.6625 },
        { id: "akhmim", name: "أخميم", lat: 26.5644, lng: 31.7464 },
        { id: "girga", name: "جرجا", lat: 26.3389, lng: 31.8919 },
        { id: "tahta", name: "طهطا", lat: 26.7689, lng: 31.5019 },
        { id: "tema", name: "طما", lat: 26.9061, lng: 31.4383 },
        { id: "balyana", name: "البلينا", lat: 26.235, lng: 31.9964 },
        { id: "maragha", name: "المراغة", lat: 26.6989, lng: 31.6019 },
        { id: "monshaah", name: "المنشأة", lat: 26.4758, lng: 31.7975 },
      ],
    },
    {
      id: "qena",
      name: "قنا",
      lat: 26.1551,
      lng: 32.716,
      bbox: [25.85, 32.02, 26.35, 32.98],
      areas: [
        { id: "qena-city", name: "مدينة قنا", lat: 26.1551, lng: 32.716 },
        { id: "new-qena", name: "قنا الجديدة", lat: 26.1917, lng: 32.7858 },
        { id: "nag-hammadi", name: "نجع حمادي", lat: 26.0503, lng: 32.2414 },
        { id: "qous", name: "قوص", lat: 25.9158, lng: 32.7647 },
        { id: "dishna", name: "دشنا", lat: 26.1244, lng: 32.4731 },
        { id: "abu-tesht", name: "أبو تشت", lat: 26.1156, lng: 32.0758 },
        { id: "farshut", name: "فرشوط", lat: 26.0558, lng: 32.1631 },
        { id: "qift", name: "قفط", lat: 25.9964, lng: 32.8153 },
        { id: "naqada", name: "نقادة", lat: 25.9022, lng: 32.7244 },
      ],
    },
    {
      id: "luxor",
      name: "الأقصر",
      lat: 25.6872,
      lng: 32.6396,
      bbox: [25.2, 32.42, 25.82, 32.82],
      areas: [
        { id: "luxor-east", name: "الأقصر (البر الشرقي)", lat: 25.6872, lng: 32.6396 },
        { id: "luxor-west", name: "القرنة (البر الغربي)", lat: 25.7206, lng: 32.6108 },
        { id: "karnak", name: "الكرنك", lat: 25.7188, lng: 32.6573 },
        { id: "esna", name: "إسنا", lat: 25.2934, lng: 32.554 },
        { id: "armant", name: "أرمنت", lat: 25.6167, lng: 32.5333 },
        { id: "new-tiba", name: "طيبة الجديدة", lat: 25.7644, lng: 32.7358 },
        { id: "bayadiya", name: "البياضية", lat: 25.635, lng: 32.6392 },
      ],
    },
    {
      id: "aswan",
      name: "أسوان",
      lat: 24.0889,
      lng: 32.8998,
      bbox: [22.3, 31.55, 25.15, 33.15],
      areas: [
        { id: "aswan-city", name: "مدينة أسوان", lat: 24.0889, lng: 32.8998 },
        { id: "nubia-west", name: "غرب سهيل (النوبة)", lat: 24.0608, lng: 32.8667 },
        { id: "new-aswan", name: "أسوان الجديدة", lat: 24.1683, lng: 32.8789 },
        { id: "kom-ombo", name: "كوم أمبو", lat: 24.4767, lng: 32.9461 },
        { id: "edfu", name: "إدفو", lat: 24.9781, lng: 32.8789 },
        { id: "daraw", name: "دراو", lat: 24.4036, lng: 32.9317 },
        { id: "abu-simbel", name: "أبو سمبل", lat: 22.3372, lng: 31.6258 },
        { id: "nasr-nuba", name: "نصر النوبة", lat: 24.4969, lng: 33.0167 },
      ],
    },
    {
      id: "red-sea",
      name: "البحر الأحمر",
      lat: 27.2579,
      lng: 33.8116,
      bbox: [24.0, 33.2, 28.45, 35.6],
      areas: [
        { id: "hurghada", name: "الغردقة (الوسط)", lat: 27.2579, lng: 33.8116 },
        { id: "hurghada-marina", name: "الغردقة مارينا", lat: 27.2244, lng: 33.8413 },
        { id: "hurghada-sakala", name: "السقالة، الغردقة", lat: 27.2255, lng: 33.8384 },
        { id: "hurghada-dahar", name: "الدهار، الغردقة", lat: 27.2557, lng: 33.8186 },
        { id: "hurghada-mamsha", name: "الممشى السياحي، الغردقة", lat: 27.1859, lng: 33.8294 },
        { id: "hurghada-kawthar", name: "الكوثر، الغردقة", lat: 27.1945, lng: 33.8226 },
        { id: "hurghada-hadaba", name: "الهضبة، الغردقة", lat: 27.2116, lng: 33.8371 },
        { id: "el-gouna", name: "الجونة", lat: 27.3942, lng: 33.6789 },
        { id: "sahl-hasheesh", name: "سهل حشيش", lat: 27.0439, lng: 33.8892 },
        { id: "makadi-bay", name: "مكادي باي", lat: 26.9897, lng: 33.8994 },
        { id: "safaga", name: "سفاجا", lat: 26.7491, lng: 33.9372 },
        { id: "quseir", name: "القصير", lat: 26.1044, lng: 34.2775 },
        { id: "marsa-alam", name: "مرسى علم", lat: 25.0676, lng: 34.8789 },
        { id: "ras-ghareb", name: "رأس غارب", lat: 28.3597, lng: 33.0778 },
        { id: "shalateen", name: "شلاتين", lat: 23.1333, lng: 35.5833 },
      ],
    },
    {
      id: "new-valley",
      name: "الوادي الجديد",
      lat: 25.439,
      lng: 30.5586,
      bbox: [24.3, 27.8, 27.2, 30.9],
      areas: [
        { id: "kharga", name: "الخارجة", lat: 25.439, lng: 30.5586 },
        { id: "dakhla", name: "الداخلة (موط)", lat: 25.4944, lng: 28.9839 },
        { id: "farafra", name: "الفرافرة", lat: 27.0586, lng: 27.9703 },
        { id: "paris-nv", name: "باريس", lat: 24.6333, lng: 30.5964 },
        { id: "balat", name: "بلاط", lat: 25.565, lng: 29.2764 },
      ],
    },
    {
      id: "matrouh",
      name: "مطروح",
      lat: 31.3543,
      lng: 27.2373,
      bbox: [29.1, 25.05, 31.65, 29.45],
      areas: [
        { id: "marsa-matrouh", name: "مرسى مطروح", lat: 31.3543, lng: 27.2373 },
        { id: "el-alamein", name: "العلمين الجديدة", lat: 30.8225, lng: 28.9539 },
        { id: "marina", name: "مارينا الساحل", lat: 30.8261, lng: 29.0008 },
        { id: "sidi-abdelrahman", name: "سيدي عبد الرحمن", lat: 30.9711, lng: 28.7422 },
        { id: "siwa", name: "واحة سيوة", lat: 29.2032, lng: 25.5195 },
        { id: "hammam-mt", name: "الحمام", lat: 30.8408, lng: 29.3939 },
        { id: "dabaa", name: "الضبعة", lat: 31.0289, lng: 28.4369 },
        { id: "ras-hekma", name: "رأس الحكمة", lat: 31.1889, lng: 27.8553 },
        { id: "sallum", name: "السلوم", lat: 31.5514, lng: 25.1586 },
      ],
    },
    {
      id: "north-sinai",
      name: "شمال سيناء",
      lat: 31.1321,
      lng: 33.8033,
      bbox: [30.7, 32.5, 31.35, 34.35],
      areas: [
        { id: "arish", name: "العريش", lat: 31.1321, lng: 33.8033 },
        { id: "bir-el-abd", name: "بئر العبد", lat: 31.0167, lng: 33.0089 },
        { id: "sheikh-zuweid", name: "الشيخ زويد", lat: 31.2119, lng: 34.1119 },
        { id: "rafah", name: "رفح", lat: 31.2817, lng: 34.2403 },
        { id: "hasana", name: "الحسنة", lat: 30.4619, lng: 33.7767 },
      ],
    },
    {
      id: "south-sinai",
      name: "جنوب سيناء",
      lat: 27.9158,
      lng: 34.3299,
      bbox: [27.7, 32.65, 29.7, 34.95],
      areas: [
        { id: "sharm", name: "شرم الشيخ", lat: 27.9158, lng: 34.3299 },
        { id: "naama-bay", name: "خليج نعمة", lat: 27.9125, lng: 34.3289 },
        { id: "soho-square", name: "سوهو سكوير", lat: 27.9592, lng: 34.3961 },
        { id: "dahab", name: "دهب", lat: 28.5091, lng: 34.5136 },
        { id: "nuweiba", name: "نويبع", lat: 29.0468, lng: 34.6634 },
        { id: "taba", name: "طابا", lat: 29.4969, lng: 34.8969 },
        { id: "saint-catherine", name: "سانت كاترين", lat: 28.5619, lng: 33.9492 },
        { id: "el-tor", name: "الطور", lat: 28.2417, lng: 33.6222 },
        { id: "ras-sedr", name: "رأس سدر", lat: 29.5919, lng: 32.7114 },
        { id: "abu-zenima", name: "أبو زنيمة", lat: 29.045, lng: 33.105 },
        { id: "abu-redis", name: "أبو رديس", lat: 28.8989, lng: 33.1903 },
      ],
    },
  ];

  const ARABIC_RE = /[\u0600-\u06FF]/;

  function normalizeArabic(text) {
    return String(text || "")
      .trim()
      .toLowerCase()
      .replace(/[\u064B-\u065F\u0670]/g, "") // إزالة التشكيل
      .replace(/[أإآ]/g, "ا")
      .replace(/ة/g, "ه")
      .replace(/ى/g, "ي")
      .replace(/^مدينه\s+/, "")
      .replace(/^حي\s+/, "")
      .replace(/^مركز\s+/, "")
      .replace(/\s+/g, " ");
  }

  function readAreasCache() {
    try {
      const raw = localStorage.getItem(AREAS_CACHE_KEY);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  }

  function writeAreasCache(map) {
    try {
      localStorage.setItem(AREAS_CACHE_KEY, JSON.stringify(map));
    } catch {
      // Ignore quota errors
    }
  }

  function getGovernorateById(govId) {
    return GOVERNORATES.find((g) => g.id === govId) || null;
  }

  function mergeAreas(baseAreas, extraAreas) {
    const seen = new Set();
    const out = [];
    const add = (area, isOsm) => {
      if (!area || !area.name || typeof area.lat !== "number" || typeof area.lng !== "number") return;
      const key = normalizeArabic(area.name);
      if (!key || key.length < 2 || seen.has(key)) return;
      seen.add(key);
      out.push({
        id: area.id || `osm_${key}`,
        name: area.name.trim(),
        lat: Number(area.lat.toFixed(6)),
        lng: Number(area.lng.toFixed(6)),
        isOsm: Boolean(isOsm),
      });
    };
    baseAreas.forEach((a) => add(a, false));
    extraAreas.forEach((a) => add(a, true));
    return out;
  }

  async function fetchOsmAreasForGov(gov) {
    const cache = readAreasCache();
    const cached = cache[gov.id];
    if (cached && Date.now() - cached.ts < AREAS_CACHE_TTL_MS && Array.isArray(cached.areas)) {
      return mergeAreas(gov.areas, cached.areas);
    }

    const [s, w, n, e] = gov.bbox;
    const query = [
      `[out:json][timeout:8][bbox:${s},${w},${n},${e}];`,
      'node["place"~"^(city|town|suburb|quarter|neighbourhood|district)$"];',
      "out 220;",
    ].join("\n");

    let payload = null;
    const deadlineAt = Date.now() + OVERPASS_TIMEOUT_MS;
    for (const url of OVERPASS_MIRRORS) {
      const remaining = deadlineAt - Date.now();
      if (remaining <= 250) break;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), Math.min(4500, remaining));
      try {
        const res = await fetch(url, {
          method: "POST",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
            Accept: "application/json",
          },
          body: new URLSearchParams({ data: query }).toString(),
          signal: controller.signal,
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const ct = String(res.headers?.get?.("content-type") || "").toLowerCase();
        const text = await res.text();
        if (ct.includes("text/html") || !text.trim().startsWith("{")) throw new Error("Invalid JSON");
        const json = JSON.parse(text);
        if (Array.isArray(json.elements) && !/runtime error|timed out|too busy/i.test(json.remark || "")) {
          payload = json;
          break;
        }
      } catch {
        // Try next mirror within total deadline
      } finally {
        clearTimeout(timer);
      }
    }

    if (!payload) {
      return mergeAreas(gov.areas, []);
    }

    // استبعاد أسماء محافظات أخرى عند تداخل حدود الخريطة (مثل القاهرة والجيزة)
    const otherGovNames = new Set(
      GOVERNORATES.filter((g) => g.id !== gov.id).map((g) => normalizeArabic(g.name)),
    );

    const extra = payload.elements
      .map((el) => {
        const tags = el.tags || {};
        const name = tags["name:ar"] || tags.name;
        if (!name || !ARABIC_RE.test(name)) return null;
        if (typeof el.lat !== "number" || typeof el.lon !== "number") return null;
        const norm = normalizeArabic(name);
        if (otherGovNames.has(norm)) return null;
        return {
          id: `osm_area_${el.id}`,
          name: name.trim(),
          lat: el.lat,
          lng: el.lon,
        };
      })
      .filter(Boolean);

    cache[gov.id] = { ts: Date.now(), areas: extra };
    writeAreasCache(cache);
    return mergeAreas(gov.areas, extra);
  }

  window.WTPEgyptLocations = {
    GOVERNORATES,
    getGovernorateById,
    fetchOsmAreasForGov,
    normalizeArabic,
  };
})();
