<?php

/**
 * Port & Pixel — the computers preset demo store (DemoThemesSeeder). Same shape as electronics.php:
 * Bangla on, banners reuse the product pictures, ten pictures (the UPS and the dock have none).
 * Generic product names, no brands. The pictures are drawings made for this project, not photos;
 * see images/manifest.json.
 */
return [
    'name' => 'Port & Pixel',
    'host' => 'computers.shop.localhost',
    'preset' => 'computers',
    'bangla' => true,
    'owner' => ['name' => 'Farhan Chowdhury', 'email' => 'owner@computers.test'],
    'branch' => 'Port & Pixel Agargaon',
    'sku' => 'PP',
    'meta_description' => 'Laptops, desktop PCs, monitors, PC parts, networking and office printers with warranty and setup help, delivered across Bangladesh by Port & Pixel.',
    'free_delivery_over' => '10000.00',
    'coupon' => ['code' => 'BUILD10', 'name' => 'Build 10', 'description' => '10% off orders over ৳20,000 with code BUILD10', 'percent' => '10', 'min' => '20000'],
    'flash_sale' => [
        'name' => 'Upgrade week', 'description' => '8% off four PC parts and network items for 72 hours',
        'percent' => '8', 'days' => 3, 'products' => ['nvme-ssd-1tb', 'ddr5-ram-kit', 'wifi6-router', 'graphics-card'],
    ],
    'out_of_stock' => 'usb-c-dock',
    // Sold at the shop counter (POS): the best sellers.
    'best_sellers' => ['nvme-ssd-1tb' => 7, 'ddr5-ram-kit' => 5, 'wifi6-router' => 4, 'office-laptop-15' => 3, 'monitor-27' => 2, 'laser-printer' => 1],
    'swatches' => ['Colour' => ['Silver' => '#cbd5e1', 'Graphite' => '#1e293b']],

    // slug => [name, picture, description, Bangla name]
    'categories' => [
        'laptops' => ['Laptops', 'office-laptop-15', 'Laptops for office work, study and creative work, with warranty and free setup.', 'ল্যাপটপ'],
        'desktops' => ['Desktop PCs', 'tower-pc', 'Ready-built tower PCs and small desktop PCs, tested before delivery.', 'ডেস্কটপ পিসি'],
        'monitors' => ['Monitors', 'monitor-27', 'Sharp monitors for spreadsheets, design work and games.', 'মনিটর'],
        'components' => ['PC parts', 'graphics-card', 'Graphics cards, SSDs and memory to build or upgrade a PC.', 'পিসি পার্টস'],
        'networking' => ['Networking', 'wifi6-router', 'Routers and network gear for the home and the small office.', 'নেটওয়ার্কিং'],
        'office' => ['Printers & power', 'laser-printer', 'Printers, UPS units and docks that keep the desk working.', 'প্রিন্টার ও পাওয়ার'],
    ],

    // The two products without a picture come first (the oldest), so the newest arrivals all have one.
    'products' => [
        'usb-c-dock' => ['name' => '9-in-1 USB-C Dock', 'category' => 'office', 'price' => '5490',
            'bn' => ['৯-ইন-১ ইউএসবি-সি ডক', 'এক তারেই মনিটর, ল্যান, কার্ড রিডার আর চার্জিং।'],
            'text' => 'One cable to the laptop gives two monitor ports, wired network, a card reader, four USB ports and 100 W charging.'],
        'ups-650va' => ['name' => '650 VA Line-interactive UPS', 'category' => 'office', 'price' => '4290',
            'variants' => ['Capacity' => ['650 VA' => ['4290', null], '1200 VA' => ['8490', null]]],
            'bn' => ['৬৫০ ভিএ লাইন-ইন্টারঅ্যাকটিভ ইউপিএস', 'বিদ্যুৎ গেলে কাজ সেভ করার সময় দেয়, ভোল্টেজ ওঠানামা সামলায়।'],
            'text' => 'Keeps a desktop PC and monitor running long enough to save your work, and smooths out voltage dips and spikes.'],
        'laser-printer' => ['name' => 'Mono Laser Printer', 'category' => 'office', 'price' => '16990',
            'bn' => ['মনো লেজার প্রিন্টার', 'মিনিটে ৩০ পাতা, দুই পিঠে ছাপা, ওয়াই-ফাই।'],
            'text' => 'A compact black-and-white laser printer: 30 pages a minute, automatic two-sided printing, Wi-Fi and a 250-sheet tray.'],
        'wifi6-router' => ['name' => 'Dual-band Wi-Fi 6 Router', 'category' => 'networking', 'price' => '6990',
            'bn' => ['ডুয়াল-ব্যান্ড ওয়াই-ফাই ৬ রাউটার', 'চার অ্যান্টেনা, পুরো ফ্ল্যাটে দ্রুত আর স্থির নেট।'],
            'text' => 'A four-antenna Wi-Fi 6 router with four gigabit ports. Covers a three-bedroom flat and handles many devices at once.'],
        'ddr5-ram-kit' => ['name' => 'DDR5 Desktop Memory Kit', 'category' => 'components', 'price' => '21990',
            'variants' => ['Kit' => ['2 × 16 GB' => ['21990', null], '2 × 32 GB' => ['39990', null]]],
            'bn' => ['ডিডিআর৫ ডেস্কটপ মেমোরি কিট', 'জোড়া মডিউল, হিট স্প্রেডারসহ, আজীবন ওয়ারেন্টি।'],
            'text' => 'A matched pair of DDR5 modules with aluminium heat spreaders. Tested together and covered by a lifetime warranty.'],
        'nvme-ssd-1tb' => ['name' => 'NVMe M.2 SSD', 'category' => 'components', 'price' => '9490', 'featured' => true,
            'variants' => ['Capacity' => ['1 TB' => ['9490', null], '2 TB' => ['17990', null]]],
            'bn' => ['এনভিএমই এম.২ এসএসডি', 'পুরোনো পিসিও কয়েক সেকেন্ডে চালু হয়।'],
            'text' => 'A fast M.2 NVMe drive that starts a PC in seconds and opens large files without waiting. Five-year warranty.'],
        'graphics-card' => ['name' => '12 GB Graphics Card', 'category' => 'components', 'price' => '64990', 'featured' => true,
            'bn' => ['১২ জিবি গ্রাফিক্স কার্ড', 'তিন ফ্যানের কুলার, গেম আর ভিডিও এডিটিংয়ের জন্য।'],
            'text' => 'A triple-fan graphics card with 12 GB of memory for 1440p games, video editing and 3D work. Needs a 650 W power supply.'],
        'monitor-27' => ['name' => '27-inch QHD Monitor', 'category' => 'monitors', 'price' => '32990', 'sale' => '29990', 'featured' => true,
            'bn' => ['২৭ ইঞ্চি কিউএইচডি মনিটর', 'ঝকঝকে ছবি, ১০০ হার্জ, উচ্চতা বদলানো যায়।'],
            'text' => 'A 27-inch 2560 × 1440 IPS monitor with a 100 Hz refresh rate, thin bezels and a stand that moves up, down and sideways.'],
        'mini-pc' => ['name' => 'Mini Desktop PC', 'category' => 'desktops', 'price' => '42990',
            'variants' => ['Memory' => ['8 GB' => ['42990', null], '16 GB' => ['48990', null]]],
            'bn' => ['মিনি ডেস্কটপ পিসি', 'হাতের তালুর সমান, মনিটরের পেছনেও বসে।'],
            'text' => 'A palm-size desktop PC that sits behind a monitor. Quiet, uses little power and runs two screens for office work.'],
        'tower-pc' => ['name' => 'Ready-built Tower PC', 'category' => 'desktops', 'price' => '74990', 'featured' => true,
            'variants' => ['Build' => ['Office' => ['74990', '69990'], 'Creator' => ['124990', null]]],
            'bn' => ['রেডি-বিল্ট টাওয়ার পিসি', 'আমরা জুড়ে, পরীক্ষা করে পাঠাই; চালু করলেই কাজ শুরু।'],
            'text' => 'A tower PC we assemble and test for 24 hours before delivery. Tidy cables, quiet fans and room to add parts later.'],
        'creator-laptop-16' => ['name' => '16-inch Creator Laptop', 'category' => 'laptops', 'price' => '164990',
            'variants' => ['Memory' => ['16 GB' => ['164990', '154990'], '32 GB' => ['184990', null]]],
            'bn' => ['১৬ ইঞ্চি ক্রিয়েটর ল্যাপটপ', 'রঙ-নির্ভুল স্ক্রিন, ভিডিও আর ডিজাইনের কাজের জন্য।'],
            'text' => 'A 16-inch laptop with a colour-accurate screen and a dedicated graphics chip for video, design and 3D work. 1 TB SSD.'],
        'office-laptop-15' => ['name' => '15.6-inch Office Laptop', 'category' => 'laptops', 'price' => '68990', 'featured' => true,
            'variants' => ['Colour' => ['Silver', 'Graphite']],
            'bn' => ['১৫.৬ ইঞ্চি অফিস ল্যাপটপ', 'পূর্ণ কিবোর্ড, সারা দিনের ব্যাটারি, দুই বছরের ওয়ারেন্টি।'],
            'text' => 'A dependable 15.6-inch laptop with a full keyboard and number pad, 16 GB of memory, a 512 GB SSD and battery for a working day. Two-year warranty.'],
    ],

    // Banners reuse the product pictures (`image`).
    'banners' => [
        'banner-hero-1' => ['image' => 'office-laptop-15', 'placement' => 'hero_slider', 'name' => 'Work laptops', 'kicker' => 'FOR WORK AND STUDY',
            'title' => 'Laptops from ৳68,990', 'subtitle' => 'Set up, updated and ready to use when the box arrives.',
            'button_label' => 'Shop laptops', 'link_url' => '/category/laptops', 'text_color' => '#111827', 'text_position' => 'left',
            'bn' => ['kicker' => 'কাজ আর পড়াশোনার জন্য', 'title' => '৳৬৮,৯৯০ থেকে ল্যাপটপ', 'subtitle' => 'সেটআপ আর আপডেট করা, বাক্স খুললেই ব্যবহার শুরু।', 'button_label' => 'ল্যাপটপ দেখুন']],
        'banner-hero-2' => ['image' => 'tower-pc', 'placement' => 'hero_slider', 'name' => 'Built PCs', 'kicker' => 'BUILT AND TESTED',
            'title' => 'Tower PCs, assembled for you', 'subtitle' => 'Tell us the work; we choose the parts and test for 24 hours.',
            'button_label' => 'Shop desktop PCs', 'link_url' => '/category/desktops', 'text_color' => '#111827', 'text_position' => 'left',
            'bn' => ['kicker' => 'তৈরি ও পরীক্ষিত', 'title' => 'আপনার জন্য তৈরি টাওয়ার পিসি', 'subtitle' => 'কাজটা বলুন; পার্টস আমরা বাছি, ২৪ ঘণ্টা পরীক্ষা করি।', 'button_label' => 'ডেস্কটপ পিসি দেখুন']],
        'banner-hero-3' => ['image' => 'monitor-27', 'placement' => 'hero_slider', 'name' => 'Monitors', 'kicker' => 'MORE ROOM TO WORK',
            'title' => 'A sharper second screen', 'subtitle' => '27-inch QHD monitors at a lower price this month.',
            'button_label' => 'Shop monitors', 'link_url' => '/category/monitors', 'text_color' => '#111827', 'text_position' => 'left',
            'bn' => ['kicker' => 'কাজের জন্য বেশি জায়গা', 'title' => 'আরও ঝকঝকে দ্বিতীয় স্ক্রিন', 'subtitle' => 'এই মাসে ২৭ ইঞ্চি কিউএইচডি মনিটর কম দামে।', 'button_label' => 'মনিটর দেখুন']],
        'banner-parts' => ['image' => 'graphics-card', 'placement' => 'home_promo', 'name' => 'PC parts', 'kicker' => 'UPGRADE',
            'title' => 'New life for an old PC', 'button_label' => 'Shop PC parts', 'link_url' => '/category/components', 'text_color' => '#111827',
            'bn' => ['kicker' => 'আপগ্রেড', 'title' => 'পুরোনো পিসিতে নতুন গতি', 'button_label' => 'পার্টস দেখুন']],
        'banner-network' => ['image' => 'wifi6-router', 'placement' => 'home_promo', 'name' => 'Networking', 'kicker' => 'HOME AND OFFICE',
            'title' => 'Wi-Fi that reaches every room', 'button_label' => 'Shop networking', 'link_url' => '/category/networking', 'text_color' => '#111827',
            'bn' => ['kicker' => 'বাসা ও অফিস', 'title' => 'প্রতিটি ঘরে পৌঁছানো ওয়াই-ফাই', 'button_label' => 'নেটওয়ার্কিং দেখুন']],
    ],

    'theme' => [
        'announcement' => ['text' => 'Free setup on every laptop and PC · free delivery over ৳10,000 · call 01700-000010', 'background' => '#1e293b', 'foreground' => '#ffffff'],
        'footer' => [
            'about' => 'Port & Pixel sells laptops, desktop PCs, parts and office gear, and sets them up so they work on day one.',
            'copyright' => '© Port & Pixel (demo store). All rights reserved.',
            'contact' => ['email' => 'help@portandpixel.test', 'phone' => '01700-000010', 'address' => 'Shop 214, Level 2, Agargaon, Dhaka 1207'],
            'social' => ['facebook' => 'https://facebook.example/portandpixel', 'youtube' => 'https://youtube.example/portandpixel'],
        ],
    ],

    'pages' => [
        'about' => ['title' => 'About us', 'bn' => 'আমাদের কথা', 'body' => '<h2>Computers that work on day one</h2><p>Port & Pixel started in 2016 as two friends building PCs for nearby offices in Agargaon. We still assemble and test every desktop ourselves.</p><p>Tell us what the computer is for and your budget; we will suggest the parts and explain why.</p>'],
        'contact' => ['title' => 'Contact us', 'bn' => 'যোগাযোগ করুন', 'body' => '<p>Need a quotation for an office, help choosing parts or a warranty claim? Send us a message or call 01700-000010, 10 am to 8 pm, Saturday to Thursday.</p>'],
        'faq' => ['title' => 'Frequently asked questions', 'bn' => 'সাধারণ জিজ্ঞাসা', 'body' => '<p>Is your question not here? Ask us from the contact page and a technician will answer.</p>'],
        'privacy' => ['title' => 'Privacy policy', 'body' => '<h2>Information we keep</h2><p>Your name, contact details, address, order history and the serial numbers needed for warranty.</p><h2>Your choices</h2><p>We never sell your details. You can update them in your account at any time.</p>'],
        'terms' => ['title' => 'Terms of service', 'body' => '<h2>Warranty</h2><p>The warranty period is shown on each product and starts on the delivery date. Keep the invoice.</p><h2>Returns</h2><p>Unopened products can be returned within 7 days of delivery; faulty products are repaired or replaced under warranty.</p>'],
    ],
    'faq' => [
        ['Warranty', 'How do I claim warranty?', '<p>Bring or send the product with its invoice. We test it and deal with the service centre for you.</p>'],
        ['Custom PCs', 'Can you build a PC to my budget?', '<p>Yes. Tell us the budget and the work; we send a parts list within one working day.</p>'],
        ['Delivery', 'How much is delivery?', '<p>Free on orders over ৳10,000; otherwise the fee is shown at checkout.</p>'],
        [null, 'Do you give quotations to offices?', '<p>Yes, with VAT invoices. Send the list from the contact page.</p>'],
    ],
    'blog' => [
        'category' => ['Buying guides', 'buying-guides', 'Plain guides to choosing and upgrading computers, from the Port & Pixel bench.'],
        'posts' => [
            ['ssd-upgrade', 'The cheapest way to speed up an old PC', 'An SSD and more memory often beat a whole new computer.', 'nvme-ssd-1tb', 3,
                '<p>If the PC takes minutes to start, the hard disk is usually the reason. Moving to an SSD makes it start in seconds.</p><p>Add memory up to 16 GB and most office PCs feel new.</p>',
                ['title' => 'পুরোনো পিসি দ্রুত করার সবচেয়ে সস্তা উপায়', 'excerpt' => 'এসএসডি আর বাড়তি মেমোরি অনেক সময় নতুন কম্পিউটারের চেয়ে ভালো সমাধান।']],
            ['laptop-or-desktop', 'Laptop or desktop for the office?', 'Three questions that settle it: where, how long and what work.', 'office-laptop-15', 10,
                '<p>A desktop gives more speed for the money and is easy to repair. A laptop goes home with you.</p><p>For a fixed desk and heavy work, choose the desktop.</p>',
                ['title' => 'অফিসের জন্য ল্যাপটপ নাকি ডেস্কটপ?', 'excerpt' => 'তিনটি প্রশ্নেই উত্তর মেলে: কোথায়, কতক্ষণ আর কী কাজ।']],
            ['router-placement', 'Where to put the router', 'Height and a clear path matter more than the number of antennas.', 'wifi6-router', 17,
                '<p>Place the router high and near the middle of the home, away from the fridge and thick walls.</p><p>Use a cable for the desktop PC and the TV when you can.</p>',
                ['title' => 'রাউটার কোথায় রাখবেন', 'excerpt' => 'অ্যান্টেনার সংখ্যার চেয়ে উচ্চতা আর খোলা জায়গা বেশি জরুরি।']],
        ],
    ],
    'testimonials' => [
        ['quote' => 'They built six office PCs in two days, labelled every cable and came back to set up the printer.', 'name' => 'Sabrina A.', 'role' => 'Banani', 'rating' => 5],
        ['quote' => 'I asked for a costly graphics card. They showed me a cheaper one was enough for my work. Honest people.', 'name' => 'Imran T.', 'role' => 'Mohammadpur', 'rating' => 5],
        ['quote' => 'The SSD upgrade made my old laptop quick again. Delivery to Khulna took four days.', 'name' => 'Nabila R.', 'role' => 'Khulna', 'rating' => 4],
    ],
    'reviewers' => [
        ['name' => 'Sabrina Ahmed', 'email' => 'sabrina@portandpixel.test', 'phone' => '01700000101', 'area' => 'Banani', 'reviews' => [
            ['office-laptop-15', 5, 'Ready out of the box', 'Updates were done and my office apps were installed. The keyboard is comfortable.'],
            ['laser-printer', 4, 'Fast and quiet', 'Prints both sides without any fuss. Wi-Fi setup took a few minutes.'],
            ['monitor-27', 5, 'Sharp text', 'Two documents side by side with room to spare. The stand goes high enough.'],
        ]],
        ['name' => 'Imran Talukder', 'email' => 'imran@portandpixel.test', 'phone' => '01700000102', 'area' => 'Mohammadpur', 'reviews' => [
            ['graphics-card', 5, 'Cool and quiet', 'Runs my editing work without the fans getting loud.'],
            ['tower-pc', 5, 'Very tidy build', 'Cables are neat inside and it arrived with the test report.'],
        ]],
        ['name' => 'Nabila Rahman', 'email' => 'nabila@portandpixel.test', 'phone' => '01700000103', 'area' => 'Dhanmondi', 'reviews' => [
            ['nvme-ssd-1tb', 5, 'Huge difference', 'My laptop now starts in ten seconds. Worth every taka.'],
            ['wifi6-router', 4, 'Covers the whole flat', 'Good signal in every room. The app could be simpler.'],
        ]],
    ],

    // P1b: answered shopper questions (DemoProductPageSeeder): [product, name, e-mail, language, question, answer].
    'questions' => [
        ['graphics-card', 'Tareq Mahmud', 'tareq@portandpixel.test', 'en', 'Will it fit a mid-tower case?', 'Yes. The card is 30 cm long and takes two and a half slots; most mid-tower cases fit it.'],
        ['office-laptop-15', 'ফারজানা ইসলাম', 'farzana@portandpixel.test', 'bn', 'মেমোরি পরে বাড়ানো যাবে?', 'হ্যাঁ, একটি স্লট খালি আছে; ৩২ জিবি পর্যন্ত বাড়ানো যায়।'],
    ],

    'features' => [
        ['icon' => 'shield-check', 'title' => 'Warranty handled by us', 'text' => 'We deal with the service centre'],
        ['icon' => 'store', 'title' => 'Free setup', 'text' => 'On every laptop and PC'],
        ['icon' => 'truck', 'title' => 'Free delivery', 'text' => 'On orders over ৳10,000'],
        ['icon' => 'headset', 'title' => 'Ask a technician', 'text' => '01700-000010, 10 am to 8 pm'],
    ],
    'newsletter' => ['background' => '#1e293b', 'foreground' => '#ffffff', 'image' => 'mini-pc'],
    'sections' => [
        ['type' => 'hero_slider', 'banners' => ['banner-hero-1', 'banner-hero-2', 'banner-hero-3']],
        ['type' => 'features_strip', 'features' => true],
        ['type' => 'category_strip', 'title' => 'Shop by department', 'categories' => ['laptops', 'desktops', 'monitors', 'components', 'networking', 'office'],
            'bn' => ['title' => 'বিভাগ অনুযায়ী কিনুন']],
        ['type' => 'product_tabs', 'title' => 'Popular this week', 'config' => ['limit' => 8, 'tabs' => [
            ['label' => 'Best sellers', 'source' => 'best_sellers'],
            ['label' => 'Just in', 'source' => 'new_arrivals'],
            ['label' => 'Staff picks', 'source' => 'featured'],
        ]], 'bn' => ['title' => 'এই সপ্তাহে জনপ্রিয়']],
        ['type' => 'banner_grid', 'banners' => ['banner-parts', 'banner-network'], 'config' => ['layout' => '2-col']],
        ['type' => 'hot_deals', 'title' => 'Upgrade week', 'subtitle' => 'Parts and network deals, three days only', 'config' => ['limit' => 4, 'view_all_url' => '/shop'],
            'bn' => ['title' => 'আপগ্রেড সপ্তাহ', 'subtitle' => 'পার্টস ও নেটওয়ার্ক অফার, মাত্র তিন দিন']],
        ['type' => 'product_grid', 'title' => 'Lower prices', 'subtitle' => 'Price cuts on laptops, monitors and PCs', 'config' => ['source' => 'on_sale', 'limit' => 8, 'columns' => 4, 'view_all_url' => '/shop'],
            'bn' => ['title' => 'কম দামে', 'subtitle' => 'ল্যাপটপ, মনিটর আর পিসিতে দাম কমেছে']],
        ['type' => 'testimonials', 'title' => 'What customers say', 'bn' => ['title' => 'ক্রেতারা যা বলেন']],
        ['type' => 'blog_posts', 'title' => 'Buying guides', 'config' => ['limit' => 3, 'view_all_url' => '/blog'], 'bn' => ['title' => 'কেনার গাইড']],
        ['type' => 'newsletter', 'title' => 'New stock and price cuts', 'config' => ['text' => 'One short e-mail a week with new arrivals and lower prices. Unsubscribe any time.', 'button_label' => 'Subscribe'],
            'bn' => ['title' => 'নতুন পণ্য ও কম দামের খবর', 'text' => 'সপ্তাহে একটি ছোট ই-মেইল: নতুন পণ্য আর কম দাম। যেকোনো সময় বন্ধ করা যায়।', 'button_label' => 'সাবস্ক্রাইব']],
    ],
];
