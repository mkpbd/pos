# ভিডিও নির্দেশিকা: শূন্য থেকে অনলাইন দোকান চালু

এই ভিডিওতে একটা একদম নতুন দোকান, **"নকশি ঘর"** (হাতে বানানো জিনিসের দোকান), শুরু থেকে অনলাইনে চালু করা হয়েছে। প্রথমে রেজিস্টার, তারপর পণ্য, ছবি, স্টক, থিম, ব্যানার, ডেলিভারি চার্জ — শেষে একজন ক্রেতা অর্ডার দেন আর দোকানদার সেটা **WEB ORDERS**-এ পান। সব ধাপ আসল সফটওয়্যারে করা, পর্দার নিচে বাংলা লেখায় বলা আছে কী হচ্ছে।

- **ভিডিও:** [video/online-store-setup.webm](video/online-store-setup.webm) (প্রায় ৮ মিনিট, ১৩৬৬×৭৬৮, শব্দ নেই — ক্রোম, এজ, ফায়ারফক্স বা VLC-তে চলে)
- **অধ্যায়ের সময়:** [video/online-store-setup.chapters.json](video/online-store-setup.chapters.json)
- আরও বিস্তারিত: [USER_MANUAL.bn.md](../USER_MANUAL.bn.md) — অধ্যায় ১৩ (অনলাইন অর্ডার), ১৭ (অনলাইন দোকান সাজানো), ১৯ (ক্রেতার চোখে দোকান)

## অধ্যায় (কোন মিনিটে কী)

| সময় | অধ্যায় |
|---|---|
| 0:00 | ১. নতুন দোকান খোলা (রেজিস্টার) |
| 0:23 | ২. ইউনিট ও ক্যাটাগরি |
| 1:01 | ৩. পণ্য, ছবি, স্টক ও অনলাইনে তোলা |
| 3:52 | ৪. অনলাইন দোকান চালু করা |
| 4:29 | ৫. দোকানের চেহারা (থিম) |
| 4:49 | ৬. ব্যানার ও হোমপেজ |
| 5:52 | ৭. ডেলিভারি চার্জ ও ক্যাশ অন ডেলিভারি |
| 6:46 | ৮. ক্রেতা হিসেবে অর্ডার দেওয়া |
| 7:34 | ৯. দোকানদারের কাছে অর্ডার |

## ভিডিওতে যে ডেমো তথ্য দেওয়া হয়েছে

| কী | মান |
|---|---|
| ব্যবসার নাম (Business name) | Nakshi Ghor |
| অনলাইন দোকানের নাম (Store name) | নকশি ঘর |
| মালিক | Rina Akter — `owner@nakshi.test` / পাসওয়ার্ড `Demo12345` |
| দোকানের ঠিকানা (টেস্ট) | `http://nakshi.shop.localhost:5173` |
| একক (Unit) | Piece (pcs) |
| ক্যাটাগরি | Candles, Ceramics, Jewellery |
| ডেলিভারি | Inside Dhaka (ঢাকা জেলা) — Home delivery ৳60; Outside Dhaka (বাকি সব বিভাগ) — Courier delivery ৳120 |
| পেমেন্ট | Cash on delivery (নতুন দোকানে আগে থেকেই চালু) |
| ক্রেতা | Sumaiya Islam, 01712345678, Dhanmondi, Dhaka |

| পণ্য | ক্যাটাগরি | কেনা দাম | বিক্রির দাম | আগের দাম | স্টক | Featured |
|---|---|---|---|---|---|---|
| Sandalwood Soy Candle | Candles | 300 | 650 | 800 | 25 | হ্যাঁ |
| Stoneware Coffee Mug | Ceramics | 220 | 450 | — | 40 | হ্যাঁ |
| Brass Leaf Earrings | Jewellery | 400 | 850 | — | 15 | হ্যাঁ |
| Ceramic Flower Vase | Ceramics | 500 | 1100 | — | 10 | না |

পণ্য আর ব্যানারের ছবি Unsplash থেকে নেওয়া (`backend/database/seeders/demo-themes/images/handmade/`, কৃতজ্ঞতা `manifest.json`-এ)।

---

## ধাপে ধাপে

### ১. নতুন দোকান খোলা — `/admin/register`

![রেজিস্টারের পরে ড্যাশবোর্ড](images/video-01-registered.png)

1. **Business name**, **Your name**, **E-mail**, **Password**, **Confirm password** দিন (পাসওয়ার্ডে অন্তত ৮ অক্ষর, অক্ষর আর সংখ্যা দুটোই)। **First branch name** খালি রাখলে "Main Branch" হয়।
2. **Create account** চাপুন। সফটওয়্যার নিজেই "Main Branch" আর **"Main Store (MAIN)"** বানায়, আপনাকে মালিক (Organization Admin) করে, টাকা BDT আর সময় ঢাকার।

> নতুন দোকানে একক, ক্যাটাগরি বা ট্যাক্স থাকে না, অনলাইন দোকানও বন্ধ থাকে — পরের ধাপগুলোতে এগুলো ঠিক করা হয়।
> খোলা রেজিস্ট্রেশন সার্ভারে `POS_REGISTRATION_ENABLED=true` থাকলে তবেই দেখায়; না থাকলে আইটি/প্ল্যাটফর্ম অ্যাডমিন দোকান খুলে দেন।

### ২. ইউনিট ও ক্যাটাগরি — **CATALOG**

![ক্যাটাগরি](images/video-02-categories.png)

1. **Units** ট্যাব → **New unit** → Name `Piece`, Code `pcs` → **Create unit**। (একক ছাড়া পণ্য সেভ হয় না।)
2. **Categories** ট্যাব → **New category** → Name → **Create category**। প্রতিটা ক্যাটাগরির জন্য আবার করুন।

### ৩. পণ্য, ছবি, স্টক ও অনলাইনে তোলা — **PRODUCTS → New product**

![নতুন পণ্যের ফর্ম আর ছবি](images/video-03-product-form.png)

1. **Name**, **Description**, **Unit** (Piece), **Category** দিন।
2. **PRICE** অংশে **Cost** (কেনা দাম) আর **Selling** (বিক্রির দাম)। **SKU** খালি রাখলে নিজে নম্বর বসে।
3. **IMAGES** অংশে **Add image** — একসাথে কয়েকটা ছবি বাছা যায় (JPG/PNG/WebP, প্রতিটা ২ MB পর্যন্ত, সর্বোচ্চ ৮টি)। প্রথম ছবিটাই তালিকায় আর দোকানে দেখায়।
4. **Create product** চাপুন — পণ্য সেভ হয়ে ছবি আপলোড হয়, পণ্যের পাতা খোলে।
5. **স্টক:** ভ্যারিয়েন্টের সারিতে **Adjust** → Store `Main Store (MAIN)` → **Add to Default**-এ সংখ্যা → **Add stock**। (আসল দোকানে সাধারণত মাল কেনা/GRN থেকে স্টক আসে।)
6. **অনলাইনে তোলা:** পাতার নিচে **Online listing** অংশ —
   - **Published** চালু = দোকানে দেখাবে।
   - **Featured** চালু = হোমপেজের "বাছাই করা পণ্য"-তে আসবে।
   - **Compare-at price** = আগের দাম; দোকানে কাটা দাম আর ছাড় দেখায়।
   - **Save online listing**।

![অনলাইন লিস্টিং](images/video-04-online-listing.png)

![পণ্যের তালিকা](images/video-05-products.png)

### ৪. অনলাইন দোকান চালু করা — **ONLINE STORE → Settings**

![দোকান চালু](images/video-06-store-open.png)

ক্রম মেনে করুন:

1. **Domains → New domain** — দোকানের ওয়েব ঠিকানা (যেমন `nakshighor.com` বা `shop.nakshighor.com`) → **Add domain**। প্রথম ডোমেইনটাই Primary। ডোমেইন ছাড়া দোকান খোলা যায় না।
2. **Store name** — ক্রেতারা যে নাম দেখবেন (বাংলায় চলে) → **Save details**।
3. **Fulfilment store** — অনলাইন অর্ডারের মাল কোন স্টোর থেকে যাবে → `Main Store (MAIN)`। **এটা না দিলে দোকানে সব পণ্য "স্টক নেই" দেখায় আর অর্ডার হয় না।**
4. **Store open to customers** চালু — দোকান খুলে গেল।
5. **Allow guest checkout** (লগইন ছাড়া অর্ডার) নতুন দোকানে আগে থেকেই চালু।

### ৫. দোকানের চেহারা — **ONLINE STORE → Theme**

![থিম](images/video-07-theme.png)

1. প্রিসেটের তালিকা থেকে একটা বাছুন (ভিডিওতে **Handmade**) → **Apply preset** → নিশ্চিত করতে আবার **Apply preset**।
2. প্রিসেট শুধু **খসড়ায়** বসে। ক্রেতাদের দেখাতে উপরে **Publish** → **Publish**।

লোগো, রং আলাদা করে বদলাতে একই পাতায় বদলে **Save draft** → **Publish** (বিস্তারিত: ম্যানুয়াল ১৭.১)।

### ৬. ব্যানার ও হোমপেজ — **ONLINE STORE → Banners**, **Homepage**

![হোমপেজের সেকশন](images/video-08-homepage.png)

1. **Banners** → **Hero slider** কার্ডে **Add banner** → **Name** → ছবির পাশে **Choose** → ছবি আপলোড করলে নিজেই বাছাই হয় → **Use image** → **Headline** (`হাতে বানানো, ভালোবাসায় মোড়ানো`), **Link** (`/shop`) → **Add banner**।
2. ব্যানার নিজে থেকে দেখায় না। **Homepage** → **Add section** →
   - **Hero slider** → **Add a banner**-এ ব্যানারটা বাছুন → **Add section**।
   - **Product grid** → Title `বাছাই করা পণ্য`, Products `Featured products` → **Add section**।
   - **Product grid** → Title `নতুন এসেছে`, Products `New arrivals` → **Add section**।

পুরো হোমপেজ নিজের মতো টেনে-এনে সাজাতে **Page builder** দেখুন (ম্যানুয়াল ১৭.৩)।

### ৭. ডেলিভারি চার্জ ও ক্যাশ অন ডেলিভারি — **ONLINE STORE → Shipping**, **Payments**

![পেমেন্ট](images/video-09-payments.png)

1. **New zone** → Zone name `Inside Dhaka` → জেলা **Dhaka** টিক → **Create zone**।
2. জোনের **Add method** → Name `Home delivery`, **Delivery fee (BDT)** `60` → **Add method**। **Cash on delivery allowed** চালু থাকে।
3. আবার **New zone** → `Outside Dhaka` → বাকি বিভাগগুলোর **All of … division** টিক (যে জেলা আগে অন্য জোনে আছে সেটা ধূসর থাকে) → **Create zone** → **Add method** `Courier delivery`, `120`।
4. **Payments**-এ **Cash on delivery** আগে থেকেই চালু। bKash বা কার্ড পরে এখানেই যোগ করা যায়।

> যে জেলা কোনো জোনে নেই, সেখানকার ক্রেতা চেকআউটে "এই জেলায় এখনো ডেলিভারি দিই না" দেখবেন।

### ৮. ক্রেতা হিসেবে অর্ডার দেওয়া — দোকানের ঠিকানা

![দোকানের হোমপেজ](images/video-10-store-home.png)

![পণ্যের পাতা](images/video-11-product-page.png)

1. দোকান খুলুন → পণ্যে চাপুন → **Add to cart** → কার্টের ড্রয়ারে **Checkout**।
2. **Full name**, **Mobile number** (০১ দিয়ে শুরু ১১ সংখ্যা), **Recipient name**, **Recipient mobile number**, **Division**, **District**, **Area / thana**, **Street address**।
3. জেলা বাছলে সেই জেলার ডেলিভারি চার্জ নিজে বসে (ঢাকা → Home delivery ৳60)।
4. **Payment method**-এ **Cash on delivery** বাছুন → **Place order**।

![চেকআউট](images/video-12-checkout.png)

![অর্ডার হয়েছে](images/video-13-order-placed.png)

### ৯. দোকানদারের কাছে অর্ডার — **WEB ORDERS**

![অনলাইন অর্ডারের তালিকা](images/video-14-web-orders.png)

নতুন অর্ডার **WEB ORDERS**-এ আসে; ক্যাশ অন ডেলিভারি অর্ডার সাথে সাথে **Confirmed** হয় (COD যাচাই চালু না থাকলে)। অর্ডারে চাপলে বিস্তারিত — এখান থেকে প্যাক, শিপ, ডেলিভারি আর COD-র টাকা মেলানো (ম্যানুয়াল অধ্যায় ১৩)। বিক্রি হওয়া পণ্যের স্টক কমে যায়।

![অর্ডারের বিস্তারিত](images/video-15-order-detail.png)

---

## ভিডিও আবার বানানো (ডেভেলপার / আইটি)

ভিডিওটা `frontend/scripts/record-online-store-video.mjs` স্ক্রিপ্ট দিয়ে আসল সফটওয়্যার চালিয়ে বানানো — এটা টেস্ট নয়, প্রতিবার **একটা নতুন দোকান** (নতুন প্রতিষ্ঠান) তৈরি করে। টেস্ট/ডেভেলপমেন্ট ডেটাবেসেই চালাবেন, আসল সার্ভারে নয়।

1. ব্যাকএন্ড চালু করুন খোলা রেজিস্ট্রেশন আর বেশি রেট-লিমিট দিয়ে (PowerShell):
   ```powershell
   $env:POS_REGISTRATION_ENABLED="true"; $env:POS_CHECKOUT_RATE_LIMIT="1000"; $env:POS_AUTH_RATE_LIMIT="100"; $env:POS_API_RATE_LIMIT="1000"; $env:PHP_CLI_SERVER_WORKERS="6"
   php artisan serve --host=127.0.0.1 --port=8071
   ```
   আরেকটা টার্মিনালে `php artisan queue:work` (ছবির ছোট সংস্করণ বানায়)।
2. ফ্রন্টএন্ড: `$env:VITE_BACKEND_ORIGIN="http://127.0.0.1:8071"; npm run dev` (পোর্ট 5173)। ব্যাকএন্ডের `.env`-এ `SANCTUM_STATEFUL_DOMAINS`-এ `*.shop.localhost:5173` আর `TRUSTED_PROXIES=127.0.0.1` লাগবে।
3. `frontend` ফোল্ডারে: `$env:SHOP="nakshi2"; node scripts/record-online-store-video.mjs`
   - প্রতিবার আলাদা `SHOP` নাম দিন (ডোমেইন আর ই-মেইল একটাই হতে পারে)।
   - `HEADED=1` দিলে ব্রাউজার চোখে দেখা যায়।
   - মাঝপথে আটকালে `failed-<SHOP>.webm/.png` থাকে; ঠিক করে `ONLY=theme,banner,shipping,shopper,orders` দিয়ে বাকি অধ্যায় একই দোকানে আবার চালানো যায়।
4. ফল: `docs/manual/video/online-store-setup.webm`, অধ্যায়ের সময় `online-store-setup.chapters.json`, আর ছবি `docs/manual/images/video-*.png`।

MP4 লাগলে: `ffmpeg -i online-store-setup.webm -c:v libx264 -crf 23 online-store-setup.mp4` (ffmpeg আলাদা করে ইনস্টল করতে হয়)। ইউটিউবে সরাসরি webm আপলোড করা যায়; অধ্যায়ের সময়গুলো বিবরণে পেস্ট করলে ভিডিওতে অধ্যায় দেখায়।
