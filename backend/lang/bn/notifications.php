<?php

/*
 * BN4: Bangla staff notifications and staff e-mails (see en/notifications.php). Digits stay
 * Latin; product, store, supplier and customer names are left as they are.
 */
return [
    'fallback' => [
        'product' => 'পণ্য',
        'a_product' => 'একটি পণ্য',
        'a_store' => 'একটি স্টোর',
        'register' => 'রেজিস্টার',
        'colleague' => 'একজন সহকর্মী',
        'someone' => 'একজন',
        'unknown_product' => 'অজানা পণ্য',
        'theme' => 'থিম',
    ],

    'date' => [
        'day_month_year' => ':day :month :year',
        'day_month_time' => ':day :month, :time24',
        'months' => [
            1 => 'জানুয়ারি', 2 => 'ফেব্রুয়ারি', 3 => 'মার্চ', 4 => 'এপ্রিল', 5 => 'মে', 6 => 'জুন',
            7 => 'জুলাই', 8 => 'আগস্ট', 9 => 'সেপ্টেম্বর', 10 => 'অক্টোবর', 11 => 'নভেম্বর', 12 => 'ডিসেম্বর',
        ],
    ],

    // Enum words inside sentences; English uses the enum's own label.
    'labels' => [
        'return_reason' => [
            'damaged' => 'ক্ষতিগ্রস্ত বা ত্রুটিপূর্ণ',
            'wrong_item' => 'ভুল পণ্য এসেছে',
            'not_as_described' => 'বর্ণনার সাথে মেলে না',
            'changed_mind' => 'মত বদলেছি',
            'other' => 'অন্যান্য',
        ],
        'approval_level' => [
            'none' => 'কোনো',
            'manager' => 'ম্যানেজারের',
            'high' => 'উচ্চ পর্যায়ের',
        ],
    ],

    'low_stock' => [
        'title' => 'স্টক কম: :product',
        'message' => ':product (:sku) — :store-এ আছে :quantity :unit, রিঅর্ডার লেভেল :level।',
    ],
    'expiry_alert' => [
        'title' => 'মেয়াদ শেষ হচ্ছে: :store',
        'message' => ':store-এ :countটি ব্যাচের মেয়াদ শেষ হয়ে গেছে বা :days দিনের মধ্যে শেষ হবে।',
    ],
    'write_offs_pending' => [
        'title' => 'রাইট-অফ অনুমোদনের অপেক্ষায়',
        'message' => ':countটি রাইট-অফ এক দিনের বেশি সময় ধরে আপনার অনুমোদনের অপেক্ষায় আছে।',
    ],

    'new_online_order' => [
        'title' => 'নতুন অনলাইন অর্ডার :number',
        'message' => ':name :total :currency-এর অর্ডার করেছেন (:method)।',
    ],
    'order_cancelled' => [
        'title' => 'গ্রাহক অর্ডার :number বাতিল করেছেন',
        'message' => ':name অর্ডারটি বাতিল করেছেন।',
        'message_with_reason' => ':name অর্ডারটি বাতিল করেছেন: :reason',
    ],
    'return_requested' => [
        'title' => 'অর্ডার :order-এর রিটার্ন অনুরোধ :number',
        'message' => ':name :amount :currency মূল্যের পণ্য ফেরত দিতে চেয়েছেন (:reason)।',
    ],

    'register_open' => [
        'title' => 'রেজিস্টার এখনো খোলা: :register',
        'message' => ':register-এর সেশন :number :hours ঘণ্টা ধরে খোলা (:since থেকে)। ক্যাশ গুনে সেশনটি বন্ধ করুন।',
    ],

    'reorder_needed' => [
        'title' => 'রিঅর্ডার দরকার: :store',
        'message' => ':store-এ :countটি পণ্য রিঅর্ডার করা দরকার।',
    ],
    'overdue_purchase_orders' => [
        'title' => 'সময় পেরোনো ক্রয় অর্ডার',
        'message' => 'সময় পেরোনো ক্রয় অর্ডার :orders (:late); বাকি ফলো-আপ :follow_ups।',
        'message_none_late' => 'সময় পেরোনো ক্রয় অর্ডার :orders; বাকি ফলো-আপ :follow_ups।',
        'orders' => ':countটি',
        'late' => 'সর্বোচ্চ :count দিন দেরি',
        'follow_ups' => ':countটি',
    ],
    'supplier_bills_due' => [
        'title' => 'সরবরাহকারীর বিল পরিশোধের সময়',
        'message' => 'মেয়াদ পেরোনো :overdue (:overdue_amount); :days মধ্যে পরিশোধযোগ্য :due_soon (:due_soon_amount)।',
        'bills' => ':countটি বিল',
        'days' => ':count দিনের',
    ],
    'procurement' => [
        'requisition_submitted' => [
            'title' => 'রিকুইজিশন :number অনুমোদনের অপেক্ষায়',
            'message' => ':name :amount :currency-এর পণ্যের জন্য রিকুইজিশন দিয়েছেন (:level অনুমোদন লাগবে)।',
            'message_no_amount' => ':name পণ্যের জন্য রিকুইজিশন দিয়েছেন (:level অনুমোদন লাগবে)।',
        ],
        'requisition_approved' => [
            'title' => 'রিকুইজিশন :number অনুমোদিত',
            'message' => 'আপনার :amount :currency-এর রিকুইজিশন :number অনুমোদিত হয়েছে।',
            'message_no_amount' => 'আপনার রিকুইজিশন :number অনুমোদিত হয়েছে।',
        ],
        'requisition_rejected' => [
            'title' => 'রিকুইজিশন :number বাতিল',
            'message' => 'আপনার রিকুইজিশন :number বাতিল হয়েছে: :reason',
        ],
        'order_pending_approval' => [
            'title' => 'ক্রয় অর্ডার :number অনুমোদনের অপেক্ষায়',
            'message' => ':amount :currency-এর ক্রয় অর্ডার :number :level অনুমোদনের অপেক্ষায় আছে।',
        ],
        'order_approved' => [
            'title' => 'ক্রয় অর্ডার :number অনুমোদিত',
            'message' => 'ক্রয় অর্ডার :number অনুমোদিত হয়েছে এবং অর্ডার দেওয়া হয়েছে।',
        ],
        'order_rejected' => [
            'title' => 'ক্রয় অর্ডার :number বাতিল',
            'message' => 'ক্রয় অর্ডার :number আবার খসড়ায় ফেরত পাঠানো হয়েছে: :reason',
        ],
        'rfq_replies_overdue' => [
            'title' => 'কোটেশন আসেনি: :number',
            'message' => ':count জন সরবরাহকারী :number-এর উত্তর দেননি (উত্তরের শেষ তারিখ :date)।',
        ],
    ],

    'daily_summary' => [
        'title' => 'দৈনিক সারাংশ: :date',
        'message' => 'বিক্রি :total :currency (:sales, :web); ক্যাশ জমা :cash :currency; রিফান্ড :refunds :currency; স্টক কম :low।',
        'sales' => ':countটি বিক্রি',
        'web_orders' => ':countটি ওয়েব অর্ডার',
        'items' => ':countটি পণ্য',
        'mail' => [
            'sales' => 'বিক্রি: :amount (:countটি বিক্রি)',
            'web_orders' => 'ওয়েব অর্ডার এসেছে: :countটি',
            'cash' => 'ক্যাশ জমা: :amount',
            'refunds' => 'রিফান্ড: :amount',
            'low_stock' => 'স্টক কম এমন পণ্য: :countটি',
            'top_products' => 'সবচেয়ে বেশি বিক্রি: :list',
            'supplier_bills' => 'সরবরাহকারীর বিল: মেয়াদ পেরোনো :overdueটি (:overdue_amount), শিগগিরই পরিশোধযোগ্য :due_soonটি (:due_soon_amount)',
            'overdue_purchase_orders' => 'সময় পেরোনো ক্রয় অর্ডার: :countটি (বাকি ফলো-আপ: :follow_upsটি)',
            'action' => 'ড্যাশবোর্ড খুলুন',
        ],
    ],

    'hr' => [
        'leave_requested' => [
            'title' => ':name-এর ছুটির আবেদন',
            'message' => ':name :from থেকে :to পর্যন্ত :days দিনের :type চেয়েছেন।',
        ],
        'leave_approved' => [
            'title' => ':type মঞ্জুর হয়েছে',
            'message' => 'আপনার :from থেকে :to পর্যন্ত :type মঞ্জুর হয়েছে।',
        ],
        'leave_rejected' => [
            'title' => ':type নামঞ্জুর হয়েছে',
            'message' => 'আপনার :from থেকে :to পর্যন্ত :type নামঞ্জুর হয়েছে।',
            'message_with_note' => 'আপনার :from থেকে :to পর্যন্ত :type নামঞ্জুর হয়েছে: :note',
        ],
    ],

    'product_question' => [
        'title' => 'পণ্য নিয়ে নতুন প্রশ্ন',
        'message' => ':name :product সম্পর্কে জানতে চেয়েছেন: :question',
    ],

    'builder' => [
        'lock_taken_over' => [
            'title' => ':name এখন :page সম্পাদনা করছেন',
            'message' => 'আপনার এডিটর এখন শুধু দেখার জন্য। যে পরিবর্তন সেভ করেননি তা আপনার ব্রাউজারে রাখা আছে: রাখতে চাইলে "আমার পরিবর্তন কপি করুন" ব্যবহার করুন।',
        ],
        'edit_requested' => [
            'title' => ':name :page সম্পাদনা করতে চান',
            'message' => 'আপনার পরিবর্তন সেভ করে এডিটর বন্ধ করুন (বা সম্পাদনা থামান), যাতে তিনি কাজ শুরু করতে পারেন।',
        ],
        'comment_mention' => [
            'title' => ':name :page-এ আপনাকে উল্লেখ করেছেন',
            'message' => 'মন্তব্যটি পড়তে ও উত্তর দিতে পেজটি খুলুন।',
        ],
        'comment_reply' => [
            'title' => ':name :page-এ উত্তর দিয়েছেন',
            'message' => 'উত্তরটি পড়তে পেজটি খুলুন।',
        ],
        'review_submitted' => [
            'title' => 'আপনার অনুমোদনের অপেক্ষায়: :page',
            'message' => ':name এই পেজের পরিবর্তন রিভিউয়ের জন্য পাঠিয়েছেন।',
            'message_with_note' => ':name এই পেজের পরিবর্তন রিভিউয়ের জন্য পাঠিয়েছেন। নোট: :note',
        ],
        'review_approved' => [
            'title' => 'অনুমোদিত: :page',
            'message' => 'আপনার পরিবর্তন অনুমোদিত হয়েছে এবং এখন স্টোরে দেখা যাচ্ছে।',
            'message_scheduled' => 'আপনার পরিবর্তন অনুমোদিত হয়েছে এবং নির্ধারিত সময়ে প্রকাশ হবে (:at)।',
        ],
        'review_sent_back' => [
            'title' => 'ফেরত পাঠানো হয়েছে: :page',
            'message' => 'আপনার পরিবর্তনে আরও কাজ দরকার: :comment',
        ],
        'schedule_failed' => [
            'title' => 'নির্ধারিত প্রকাশ ব্যর্থ: :page',
            'message' => ':reason স্টোরে কিছুই বদলানো হয়নি।',
            'reason' => 'পরিবর্তনগুলো প্রকাশ করা যায়নি।',
        ],
    ],

    'form_submission' => [
        'title' => 'নতুন ফর্ম জমা: :form',
    ],

    'account_locked' => [
        'subject' => 'আপনার অ্যাকাউন্ট লক করা হয়েছে',
        'locked' => 'বারবার ভুল সাইন-ইনের পর আপনার অ্যাকাউন্ট লক করা হয়েছে। :minutes মিনিট পরে আবার চেষ্টা করুন, অথবা আপনার অ্যাডমিনিস্ট্রেটরকে আনলক করতে বলুন।',
        'not_you' => 'এটি আপনি না হলে, কেউ হয়তো আপনার ই-মেইল ঠিকানা জানে: পাসওয়ার্ড রিসেট করুন এবং টু-ফ্যাক্টর সাইন-ইন চালু করার কথা ভাবুন।',
        'action' => 'পাসওয়ার্ড রিসেট করুন',
    ],
    'two_factor' => [
        'enabled_subject' => 'টু-ফ্যাক্টর সাইন-ইন চালু হয়েছে',
        'enabled' => 'আপনার অ্যাকাউন্টে টু-ফ্যাক্টর সাইন-ইন চালু হয়েছে। এখন থেকে পাসওয়ার্ড এবং অথেনটিকেটর অ্যাপের কোড দিয়ে সাইন ইন করবেন।',
        'recovery_codes' => 'রিকভারি কোডগুলো নিরাপদ জায়গায় রাখুন: ফোন হারালে প্রতিটি কোড দিয়ে একবার সাইন ইন করা যায়।',
        'disabled_subject' => 'টু-ফ্যাক্টর সাইন-ইন বন্ধ হয়েছে',
        'disabled' => 'আপনার অ্যাকাউন্টে টু-ফ্যাক্টর সাইন-ইন বন্ধ হয়েছে। এখন শুধু পাসওয়ার্ড দিয়ে সাইন ইন করবেন।',
        'reset_subject' => 'আপনার টু-ফ্যাক্টর সাইন-ইন রিসেট হয়েছে',
        'reset' => 'একজন অ্যাডমিনিস্ট্রেটর আপনার অ্যাকাউন্টের টু-ফ্যাক্টর সাইন-ইন রিসেট করেছেন। আপনার অথেনটিকেটর অ্যাপ ও রিকভারি কোড আর কাজ করবে না।',
        'set_up_again' => 'আপনার প্রতিষ্ঠানে টু-ফ্যাক্টর সাইন-ইন বাধ্যতামূলক হলে, পরের বার সাইন ইন করার সময় আবার সেট আপ করতে বলা হবে।',
        'not_you' => 'এটি আপনি না হলে, এখনই পাসওয়ার্ড বদলান এবং আপনার অ্যাডমিনিস্ট্রেটরের সাথে যোগাযোগ করুন।',
        'action' => 'প্রোফাইল খুলুন',
    ],

    'mail' => [
        'hello' => 'হ্যালো!',
        'whoops' => 'দুঃখিত!',
        'regards' => 'ধন্যবাদান্তে,',
        'trouble' => "\":actionText\" বোতামে ক্লিক করতে সমস্যা হলে নিচের লিংকটি কপি করে\nআপনার ওয়েব ব্রাউজারে পেস্ট করুন:",
    ],
];
