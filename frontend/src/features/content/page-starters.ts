/**
 * CE1: ready-made pages for Content → Pages → New. One click fills the title, address, text and
 * search texts in English with their Bangla translation; the owner then edits the parts in
 * [brackets]. Only formatting the server keeps (ADR-009): h2–h4, p, strong, lists, links, tables, and
 * the editor's design blocks (CE2: FAQ items, info box, button).
 * `{shop}` becomes the organization's name.
 */

export const PAGE_STARTERS = ['about', 'contact', 'faq', 'returns', 'delivery', 'privacy', 'terms'] as const
export type PageStarterKey = (typeof PAGE_STARTERS)[number]

type Texts = { title: string; body: string; seoTitle: string; seoDescription: string }
type Starter = { slug: string; en: Texts; bn: Texts }

const STARTERS: Record<PageStarterKey, Starter> = {
  about: {
    slug: 'about-us',
    en: {
      title: 'About us',
      seoTitle: 'About {shop}',
      seoDescription: 'Who we are, what we sell and why customers shop with {shop}.',
      body: `<h2>Who we are</h2>
<p>{shop} started in [year] with one simple idea: [what makes your shop different, e.g. good products at a fair price].</p>
<h2>What we offer</h2>
<ul><li><p>[Your main products or categories]</p></li><li><p>Genuine products, checked before they are sent</p></li><li><p>Cash on delivery all over Bangladesh</p></li></ul>
<h2>Why customers choose us</h2>
<p>We answer every call and message, deliver on time and make returns simple. <strong>Thank you for shopping with us.</strong></p>
<p class="cms-buttons"><a class="cms-btn" href="/shop">Shop now</a></p>`,
    },
    bn: {
      title: 'আমাদের সম্পর্কে',
      seoTitle: '{shop} সম্পর্কে',
      seoDescription: 'আমরা কারা, কী বিক্রি করি এবং কেন ক্রেতারা {shop} থেকে কেনেন।',
      body: `<h2>আমরা কারা</h2>
<p>{shop} শুরু হয় [সাল] সালে একটি সহজ ভাবনা থেকে: [আপনার দোকানের বিশেষত্ব, যেমন ন্যায্য দামে ভালো পণ্য]।</p>
<h2>আমরা যা দিই</h2>
<ul><li><p>[আপনার প্রধান পণ্য বা ক্যাটাগরি]</p></li><li><p>আসল পণ্য, পাঠানোর আগে যাচাই করা</p></li><li><p>সারা বাংলাদেশে ক্যাশ অন ডেলিভারি</p></li></ul>
<h2>ক্রেতারা কেন আমাদের বেছে নেন</h2>
<p>আমরা প্রতিটি কল ও মেসেজের উত্তর দিই, সময়মতো ডেলিভারি করি এবং রিটার্ন সহজ রাখি। <strong>আমাদের সাথে কেনাকাটার জন্য ধন্যবাদ।</strong></p>
<p class="cms-buttons"><a class="cms-btn" href="/shop">এখনই কিনুন</a></p>`,
    },
  },
  contact: {
    slug: 'contact',
    en: {
      title: 'Contact us',
      seoTitle: 'Contact {shop}',
      seoDescription: 'Phone, WhatsApp, email and address of {shop}. We are happy to help.',
      body: `<h2>We are happy to help</h2>
<p>Questions about a product or an order? Reach us any way you like.</p>
<ul><li><p><strong>Phone / WhatsApp:</strong> [01XXXXXXXXX]</p></li><li><p><strong>Email:</strong> [you@example.com]</p></li><li><p><strong>Address:</strong> [house, road, area, city]</p></li><li><p><strong>Open:</strong> [Saturday–Thursday, 10 am – 8 pm]</p></li></ul>
<div class="cms-box cms-box-info"><p>For an order, please keep your order number ready.</p></div>
<p class="cms-buttons"><a class="cms-btn" href="/track-order">Track your order</a></p>`,
    },
    bn: {
      title: 'যোগাযোগ',
      seoTitle: '{shop}-এর সাথে যোগাযোগ',
      seoDescription: '{shop}-এর ফোন, হোয়াটসঅ্যাপ, ইমেইল ও ঠিকানা। আমরা সাহায্য করতে প্রস্তুত।',
      body: `<h2>আমরা সাহায্য করতে প্রস্তুত</h2>
<p>কোনো পণ্য বা অর্ডার নিয়ে প্রশ্ন? যেভাবে সুবিধা, আমাদের জানান।</p>
<ul><li><p><strong>ফোন / হোয়াটসঅ্যাপ:</strong> [01XXXXXXXXX]</p></li><li><p><strong>ইমেইল:</strong> [you@example.com]</p></li><li><p><strong>ঠিকানা:</strong> [বাড়ি, রোড, এলাকা, শহর]</p></li><li><p><strong>খোলা থাকে:</strong> [শনিবার–বৃহস্পতিবার, সকাল 10টা – রাত 8টা]</p></li></ul>
<div class="cms-box cms-box-info"><p>অর্ডারের বিষয়ে জানতে অর্ডার নম্বরটি হাতে রাখুন।</p></div>
<p class="cms-buttons"><a class="cms-btn" href="/track-order">অর্ডার ট্র্যাক করুন</a></p>`,
    },
  },
  faq: {
    slug: 'faq',
    en: {
      title: 'Frequently asked questions',
      seoTitle: 'FAQ – {shop}',
      seoDescription: 'Answers about ordering, delivery, payment and returns at {shop}.',
      body: `<details class="cms-faq"><summary>How do I place an order?</summary><p>Add the products to your cart, open the cart and press Checkout. Give your name, phone and address. We call to confirm before sending.</p></details>
<details class="cms-faq"><summary>How long does delivery take?</summary><p>Inside Dhaka [1–2] days, outside Dhaka [2–4] days.</p></details>
<details class="cms-faq"><summary>How can I pay?</summary><p>Cash on delivery, or [bKash / Nagad / card] before delivery.</p></details>
<details class="cms-faq"><summary>Can I return a product?</summary><p>Yes, within [7] days if it is unused and in its original packing. See our return policy for details.</p></details>
<details class="cms-faq"><summary>How do I track my order?</summary><p>Use Track order in the menu with your order number and phone.</p></details>`,
    },
    bn: {
      title: 'সাধারণ প্রশ্নোত্তর',
      seoTitle: 'প্রশ্নোত্তর – {shop}',
      seoDescription: '{shop}-এ অর্ডার, ডেলিভারি, পেমেন্ট ও রিটার্ন নিয়ে উত্তর।',
      body: `<details class="cms-faq"><summary>কীভাবে অর্ডার করব?</summary><p>পণ্য কার্টে যোগ করুন, কার্ট খুলে চেকআউট চাপুন। নাম, ফোন ও ঠিকানা দিন। পাঠানোর আগে আমরা ফোন করে নিশ্চিত করি।</p></details>
<details class="cms-faq"><summary>ডেলিভারিতে কত দিন লাগে?</summary><p>ঢাকার ভেতরে [1–2] দিন, ঢাকার বাইরে [2–4] দিন।</p></details>
<details class="cms-faq"><summary>কীভাবে পেমেন্ট করব?</summary><p>ক্যাশ অন ডেলিভারি, অথবা ডেলিভারির আগে [বিকাশ / নগদ / কার্ড]।</p></details>
<details class="cms-faq"><summary>পণ্য ফেরত দেওয়া যায়?</summary><p>হ্যাঁ, [7] দিনের মধ্যে, পণ্য অব্যবহৃত ও মূল প্যাকেটে থাকলে। বিস্তারিত রিটার্ন নীতিতে দেখুন।</p></details>
<details class="cms-faq"><summary>অর্ডার কীভাবে ট্র্যাক করব?</summary><p>মেনুর অর্ডার ট্র্যাক থেকে অর্ডার নম্বর ও ফোন দিয়ে দেখুন।</p></details>`,
    },
  },
  returns: {
    slug: 'return-policy',
    en: {
      title: 'Return and refund policy',
      seoTitle: 'Return and refund policy – {shop}',
      seoDescription: 'How to return a product to {shop} and how refunds work.',
      body: `<h2>Returns</h2>
<p>You can return a product within <strong>[7] days</strong> of delivery when it is unused, undamaged and in its original packing with the receipt.</p>
<h2>Products we can't take back</h2>
<ul><li><p>[Underwear, cosmetics once opened, food]</p></li><li><p>Products damaged after delivery</p></li></ul>
<h2>How to return</h2>
<ol><li><p>Call or message us at [01XXXXXXXXX] with your order number.</p></li><li><p>We arrange the pick-up or tell you where to send it.</p></li><li><p>We check the product and confirm your refund or exchange.</p></li></ol>
<h2>Refunds</h2>
<p>Refunds are paid within [7] working days by [bKash / bank transfer / store credit]. A wrong or damaged product is replaced free of charge.</p>`,
    },
    bn: {
      title: 'রিটার্ন ও রিফান্ড নীতি',
      seoTitle: 'রিটার্ন ও রিফান্ড নীতি – {shop}',
      seoDescription: '{shop}-এ কীভাবে পণ্য ফেরত দেবেন এবং রিফান্ড কীভাবে হয়।',
      body: `<h2>রিটার্ন</h2>
<p>ডেলিভারির <strong>[7] দিনের</strong> মধ্যে পণ্য ফেরত দিতে পারবেন, যদি পণ্যটি অব্যবহৃত, অক্ষত এবং রসিদসহ মূল প্যাকেটে থাকে।</p>
<h2>যে পণ্য ফেরত নেওয়া হয় না</h2>
<ul><li><p>[অন্তর্বাস, খোলা প্রসাধনী, খাবার]</p></li><li><p>ডেলিভারির পরে নষ্ট হওয়া পণ্য</p></li></ul>
<h2>কীভাবে ফেরত দেবেন</h2>
<ol><li><p>অর্ডার নম্বরসহ [01XXXXXXXXX] নম্বরে কল বা মেসেজ করুন।</p></li><li><p>আমরা পিক-আপের ব্যবস্থা করব বা কোথায় পাঠাবেন জানাব।</p></li><li><p>পণ্য যাচাই করে রিফান্ড বা এক্সচেঞ্জ নিশ্চিত করব।</p></li></ol>
<h2>রিফান্ড</h2>
<p>[7] কর্মদিবসের মধ্যে [বিকাশ / ব্যাংক ট্রান্সফার / স্টোর ক্রেডিট]-এ রিফান্ড দেওয়া হয়। ভুল বা ত্রুটিপূর্ণ পণ্য বিনা খরচে বদলে দেওয়া হয়।</p>`,
    },
  },
  delivery: {
    slug: 'delivery',
    en: {
      title: 'Delivery information',
      seoTitle: 'Delivery information – {shop}',
      seoDescription: 'Delivery areas, charges and times of {shop}.',
      body: `<h2>Where we deliver</h2>
<p>All over Bangladesh, to your door.</p>
<h2>Charges and times</h2>
<table><tbody><tr><th><p>Area</p></th><th><p>Charge</p></th><th><p>Time</p></th></tr><tr><td><p>Inside Dhaka</p></td><td><p>[৳60]</p></td><td><p>[1–2 days]</p></td></tr><tr><td><p>Outside Dhaka</p></td><td><p>[৳120]</p></td><td><p>[2–4 days]</p></td></tr></tbody></table>
<h2>Good to know</h2>
<ul><li><p>We call to confirm every order before sending it.</p></li><li><p>Please check the product in front of the delivery person.</p></li><li><p>Orders placed after [6 pm] are sent the next working day.</p></li></ul>`,
    },
    bn: {
      title: 'ডেলিভারি তথ্য',
      seoTitle: 'ডেলিভারি তথ্য – {shop}',
      seoDescription: '{shop}-এর ডেলিভারি এলাকা, চার্জ ও সময়।',
      body: `<h2>কোথায় ডেলিভারি দিই</h2>
<p>সারা বাংলাদেশে, আপনার দরজায়।</p>
<h2>চার্জ ও সময়</h2>
<table><tbody><tr><th><p>এলাকা</p></th><th><p>চার্জ</p></th><th><p>সময়</p></th></tr><tr><td><p>ঢাকার ভেতরে</p></td><td><p>[৳60]</p></td><td><p>[1–2 দিন]</p></td></tr><tr><td><p>ঢাকার বাইরে</p></td><td><p>[৳120]</p></td><td><p>[2–4 দিন]</p></td></tr></tbody></table>
<h2>জেনে রাখুন</h2>
<ul><li><p>পাঠানোর আগে প্রতিটি অর্ডার ফোন করে নিশ্চিত করি।</p></li><li><p>ডেলিভারি ম্যানের সামনে পণ্য দেখে নিন।</p></li><li><p>[সন্ধ্যা 6টার] পরের অর্ডার পরের কর্মদিবসে পাঠানো হয়।</p></li></ul>`,
    },
  },
  privacy: {
    slug: 'privacy-policy',
    en: {
      title: 'Privacy policy',
      seoTitle: 'Privacy policy – {shop}',
      seoDescription: 'What personal information {shop} keeps and how it is used.',
      body: `<h2>What we keep</h2>
<p>Your name, phone, email and delivery address, and the orders you place with {shop}.</p>
<h2>Why we keep it</h2>
<ul><li><p>To deliver your orders and contact you about them</p></li><li><p>To answer your questions and handle returns</p></li><li><p>To send offers, only if you agreed to receive them</p></li></ul>
<h2>Who we share it with</h2>
<p>Only the courier that delivers your order and the payment service you choose. We never sell your information.</p>
<h2>Your choices</h2>
<p>Ask us at [you@example.com] to see, correct or delete your information.</p>`,
    },
    bn: {
      title: 'গোপনীয়তা নীতি',
      seoTitle: 'গোপনীয়তা নীতি – {shop}',
      seoDescription: '{shop} কোন ব্যক্তিগত তথ্য রাখে এবং কীভাবে ব্যবহার করে।',
      body: `<h2>আমরা কী তথ্য রাখি</h2>
<p>আপনার নাম, ফোন, ইমেইল ও ডেলিভারির ঠিকানা, এবং {shop}-এ করা আপনার অর্ডারগুলো।</p>
<h2>কেন রাখি</h2>
<ul><li><p>অর্ডার ডেলিভারি দিতে ও সে বিষয়ে যোগাযোগ করতে</p></li><li><p>আপনার প্রশ্নের উত্তর দিতে ও রিটার্ন সামলাতে</p></li><li><p>অফার পাঠাতে, কেবল আপনি রাজি থাকলে</p></li></ul>
<h2>কার সাথে শেয়ার করি</h2>
<p>শুধু যে কুরিয়ার অর্ডার পৌঁছে দেয় এবং আপনার বেছে নেওয়া পেমেন্ট সেবা। আমরা কখনো আপনার তথ্য বিক্রি করি না।</p>
<h2>আপনার অধিকার</h2>
<p>আপনার তথ্য দেখতে, ঠিক করতে বা মুছতে [you@example.com]-এ লিখুন।</p>`,
    },
  },
  terms: {
    slug: 'terms',
    en: {
      title: 'Terms and conditions',
      seoTitle: 'Terms and conditions – {shop}',
      seoDescription: 'The terms for buying from {shop}.',
      body: `<h2>Orders</h2>
<p>An order is confirmed when we call or message you to confirm it. We may cancel an order when a product is out of stock or a price was shown wrongly; any payment is then refunded in full.</p>
<h2>Prices</h2>
<p>Prices are in Bangladeshi taka and include VAT where it applies. The delivery charge is shown at checkout.</p>
<h2>Payment</h2>
<p>Cash on delivery or the online methods shown at checkout.</p>
<h2>Returns</h2>
<p>See our <a href="/pages/return-policy">return and refund policy</a>.</p>
<h2>Questions</h2>
<p>Contact {shop} at [01XXXXXXXXX] or [you@example.com].</p>`,
    },
    bn: {
      title: 'শর্তাবলি',
      seoTitle: 'শর্তাবলি – {shop}',
      seoDescription: '{shop} থেকে কেনাকাটার শর্তাবলি।',
      body: `<h2>অর্ডার</h2>
<p>আমরা ফোন বা মেসেজে নিশ্চিত করলে অর্ডার কনফার্ম হয়। পণ্য স্টকে না থাকলে বা দাম ভুল দেখালে অর্ডার বাতিল হতে পারে; সেক্ষেত্রে পরিশোধিত টাকা পুরো ফেরত দেওয়া হয়।</p>
<h2>দাম</h2>
<p>দাম বাংলাদেশি টাকায়, প্রযোজ্য ক্ষেত্রে ভ্যাটসহ। ডেলিভারি চার্জ চেকআউটে দেখানো হয়।</p>
<h2>পেমেন্ট</h2>
<p>ক্যাশ অন ডেলিভারি অথবা চেকআউটে দেখানো অনলাইন পদ্ধতি।</p>
<h2>রিটার্ন</h2>
<p>আমাদের <a href="/pages/return-policy">রিটার্ন ও রিফান্ড নীতি</a> দেখুন।</p>
<h2>প্রশ্ন</h2>
<p>{shop}-এর সাথে যোগাযোগ করুন [01XXXXXXXXX] বা [you@example.com]-এ।</p>`,
    },
  },
}

export type FilledStarter = { slug: string; title: string; body: string; seoTitle: string; seoDescription: string; bn: { title: string; body_html: string; seo_title: string; seo_description: string } }

/** The starter's texts with `{shop}` replaced (a blank name reads "our shop" / "আমাদের দোকান"). */
export function fillStarter(key: PageStarterKey, shopName: string | null | undefined): FilledStarter {
  const s = STARTERS[key]
  const name = shopName?.trim()
  const en = (text: string) => text.replaceAll('{shop}', name || 'our shop')
  const bn = (text: string) => text.replaceAll('{shop}', name || 'আমাদের দোকান')
  return {
    slug: s.slug,
    title: en(s.en.title),
    body: en(s.en.body).replace(/>\n</g, '><'),
    seoTitle: en(s.en.seoTitle),
    seoDescription: en(s.en.seoDescription),
    bn: { title: bn(s.bn.title), body_html: bn(s.bn.body).replace(/>\n</g, '><'), seo_title: bn(s.bn.seoTitle), seo_description: bn(s.bn.seoDescription) },
  }
}
