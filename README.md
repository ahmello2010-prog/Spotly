# WHAT'S THE PLAN? — مش عارف تخرج فين؟

منصة مصرية لاكتشاف الخروجات بتشتغل كموقع **Static** (HTML + CSS + JavaScript عادي) عربي RTL وموبايل-أولًا.

## مصدر البيانات
- مصدر الأماكن هو **Google Places API (New)** عبر **Text Search**.
- المفتاح محفوظ محليًا في ملف `.env` فقط (`GOOGLE_MAPS_API_KEY`) وما بيظهرش في كود المتصفح أبدًا.
- أي طلب لـ Google بيتم من سكريبتات Python الأوفلاين بس، وبتنتج ملف `data/places.json` اللي الموقع بيقراه مباشرة.

## الإعداد والتشغيل (أوفلاين)
1. ثبّت مكتبة `python-dotenv`:
   ```bash
   pip install python-dotenv
   ```
2. انسخ `.env.example` إلى `.env` وحط مفتاحك:
   ```bash
   cp .env.example .env
   ```
   ```env
   GOOGLE_MAPS_API_KEY=your_key_here
   ```
3. اسحب الأماكن للكاش (`data/cache/places_cache.json`):
   ```bash
   python3 scripts/fetch_google_places.py
   ```
4. ابنِ ملف الموقع النهائي (`data/places.json`):
   ```bash
   python3 scripts/build_places.py
   ```

## النشر
- الموقع static بالكامل، تقدر تنشر مجلد `dist/` بعد `npm run build` على Vercel أو Cloudflare Pages أو GitHub Pages.
- تأكد قبل النشر من مراجعة سياسات Google Maps Platform الخاصة بالكاش وتخزين البيانات.
