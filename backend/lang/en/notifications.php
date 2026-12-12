<?php

/*
 * BN4: staff notifications (bell titles and messages) and staff e-mails. Each recipient gets
 * their copy in their own language (User::preferredLocale); bn/notifications.php holds Bangla.
 * Counted lines are "singular|plural" (trans_choice) — no spaces around the "|".
 */
return [
    'fallback' => [
        'product' => 'product',
        'a_product' => 'a product',
        'a_store' => 'a store',
        'register' => 'Register',
        'colleague' => 'A colleague',
        'someone' => 'Someone',
        'unknown_product' => 'Unknown product',
        'theme' => 'Theme',
    ],

    'date' => [
        'day_month_year' => ':day :month :year',
        'day_month_time' => ':day :month, :time',
        'months' => [
            1 => 'Jan', 2 => 'Feb', 3 => 'Mar', 4 => 'Apr', 5 => 'May', 6 => 'Jun',
            7 => 'Jul', 8 => 'Aug', 9 => 'Sep', 10 => 'Oct', 11 => 'Nov', 12 => 'Dec',
        ],
    ],

    'low_stock' => [
        'title' => 'Low stock: :product',
        'message' => ':product (:sku) is at :quantity :unit in :store — reorder level :level.',
    ],
    'expiry_alert' => [
        'title' => 'Expiring stock: :store',
        'message' => ':count batch at :store has expired or expires within :days days.|:count batches at :store have expired or expire within :days days.',
    ],
    'write_offs_pending' => [
        'title' => 'Write-offs waiting for approval',
        'message' => ':count write-off is waiting for your approval for more than a day.|:count write-offs are waiting for your approval for more than a day.',
    ],

    'new_online_order' => [
        'title' => 'New online order :number',
        'message' => ':name ordered :total :currency (:method).',
    ],
    'order_cancelled' => [
        'title' => 'Order :number cancelled by the customer',
        'message' => ':name cancelled the order.',
        'message_with_reason' => ':name cancelled the order: :reason',
    ],
    'return_requested' => [
        'title' => 'Return :number requested for order :order',
        'message' => ':name asked to return items (:reason) worth :amount :currency.',
    ],

    'register_open' => [
        'title' => 'Register still open: :register',
        'message' => 'Session :number on :register has been open for :hours hours (since :since). Count the cash and close it.',
    ],

    'reorder_needed' => [
        'title' => 'Reorder needed: :store',
        'message' => ':count item needs reordering at :store.|:count items need reordering at :store.',
    ],
    'overdue_purchase_orders' => [
        'title' => 'Overdue purchase orders',
        'message' => ':orders overdue (:late); :follow_ups due.',
        'message_none_late' => ':orders overdue; :follow_ups due.',
        'orders' => ':count purchase order|:count purchase orders',
        'late' => 'up to :count day late|up to :count days late',
        'follow_ups' => ':count follow-up|:count follow-ups',
    ],
    'supplier_bills_due' => [
        'title' => 'Supplier bills due',
        'message' => ':overdue overdue (:overdue_amount); :due_soon due within :days (:due_soon_amount).',
        'bills' => ':count bill|:count bills',
        'days' => ':count day|:count days',
    ],
    'procurement' => [
        'requisition_submitted' => [
            'title' => 'Requisition :number needs approval',
            'message' => ':name requested goods for :amount :currency (:level approval).',
            'message_no_amount' => ':name requested goods (:level approval).',
        ],
        'requisition_approved' => [
            'title' => 'Requisition :number approved',
            'message' => 'Your requisition :number for :amount :currency was approved.',
            'message_no_amount' => 'Your requisition :number was approved.',
        ],
        'requisition_rejected' => [
            'title' => 'Requisition :number rejected',
            'message' => 'Your requisition :number was rejected: :reason',
        ],
        'order_pending_approval' => [
            'title' => 'Purchase order :number needs approval',
            'message' => 'Purchase order :number for :amount :currency is waiting for :level approval.',
        ],
        'order_approved' => [
            'title' => 'Purchase order :number approved',
            'message' => 'Purchase order :number was approved and is now ordered.',
        ],
        'order_rejected' => [
            'title' => 'Purchase order :number rejected',
            'message' => 'Purchase order :number was sent back to draft: :reason',
        ],
        'rfq_replies_overdue' => [
            'title' => 'Quotes overdue: :number',
            'message' => ':count supplier has not answered :number (reply by :date).|:count suppliers have not answered :number (reply by :date).',
        ],
    ],

    'daily_summary' => [
        'title' => 'Daily summary for :date',
        'message' => 'Sales :total :currency from :sales and :web; cash collected :cash :currency; refunds :refunds :currency; :low low on stock.',
        'sales' => ':count sale|:count sales',
        'web_orders' => ':count web order|:count web orders',
        'items' => ':count item|:count items',
        'mail' => [
            'sales' => 'Sales: :amount from :count sale(s)',
            'web_orders' => 'Web orders placed: :count',
            'cash' => 'Cash collected: :amount',
            'refunds' => 'Refunds: :amount',
            'low_stock' => 'Items low on stock: :count',
            'top_products' => 'Top products: :list',
            'supplier_bills' => 'Supplier bills: :overdue overdue (:overdue_amount), :due_soon due soon (:due_soon_amount)',
            'overdue_purchase_orders' => 'Overdue purchase orders: :count (follow-ups due: :follow_ups)',
            'action' => 'Open the dashboard',
        ],
    ],

    'hr' => [
        'leave_requested' => [
            'title' => 'Leave request from :name',
            'message' => ':name asked for :days day(s) of :type from :from to :to.',
        ],
        'leave_approved' => [
            'title' => ':type approved',
            'message' => 'Your :type from :from to :to was approved.',
        ],
        'leave_rejected' => [
            'title' => ':type rejected',
            'message' => 'Your :type from :from to :to was rejected.',
            'message_with_note' => 'Your :type from :from to :to was rejected: :note',
        ],
    ],

    'product_question' => [
        'title' => 'New product question',
        'message' => ':name asked about :product: :question',
    ],

    'builder' => [
        'lock_taken_over' => [
            'title' => ':name took over editing :page',
            'message' => 'Your editor is now view-only. Changes you had not saved are kept in your browser: use "Copy my changes" to keep them.',
        ],
        'edit_requested' => [
            'title' => ':name asks to edit :page',
            'message' => 'Save your changes and close the editor (or stop editing) so they can take over.',
        ],
        'comment_mention' => [
            'title' => ':name mentioned you on :page',
            'message' => 'Open the page to read the comment and reply.',
        ],
        'comment_reply' => [
            'title' => ':name replied on :page',
            'message' => 'Open the page to read the reply.',
        ],
        'review_submitted' => [
            'title' => 'Waiting for your approval: :page',
            'message' => ':name sent changes to this page for review.',
            'message_with_note' => ':name sent changes to this page for review. Note: :note',
        ],
        'review_approved' => [
            'title' => 'Approved: :page',
            'message' => 'Your changes were approved and are now live.',
            'message_scheduled' => 'Your changes were approved and will be published at the scheduled time (:at).',
        ],
        'review_sent_back' => [
            'title' => 'Sent back: :page',
            'message' => 'Your changes need more work: :comment',
        ],
        'schedule_failed' => [
            'title' => 'Scheduled publish failed: :page',
            'message' => ':reason Nothing was changed on the store.',
            'reason' => 'The changes could not be published.',
        ],
    ],

    'form_submission' => [
        'title' => 'New form submission: :form',
    ],

    'account_locked' => [
        'subject' => 'Your account was locked',
        'locked' => 'Your account was locked after many failed sign-ins. You can try again in :minutes minutes, or ask your administrator to unlock it.',
        'not_you' => "If this wasn't you, someone may know your e-mail address: reset your password and consider turning on two-factor sign-in.",
        'action' => 'Reset your password',
    ],
    'two_factor' => [
        'enabled_subject' => 'Two-factor sign-in was turned on',
        'enabled' => 'Two-factor sign-in was turned on for your account. From now on you sign in with your password and a code from your authenticator app.',
        'recovery_codes' => 'Keep your recovery codes somewhere safe: each one lets you sign in once if you lose your phone.',
        'disabled_subject' => 'Two-factor sign-in was turned off',
        'disabled' => 'Two-factor sign-in was turned off for your account. You now sign in with your password only.',
        'reset_subject' => 'Your two-factor sign-in was reset',
        'reset' => 'An administrator reset two-factor sign-in for your account. Your authenticator app and recovery codes no longer work.',
        'set_up_again' => 'If your organization requires two-factor sign-in, you will be asked to set it up again the next time you sign in.',
        'not_you' => "If this wasn't you, change your password and contact your administrator right away.",
        'action' => 'Open your profile',
    ],

    // The e-mail frame of staff e-mails in other languages (English keeps Laravel's own).
    'mail' => [
        'hello' => 'Hello!',
        'whoops' => 'Whoops!',
        'regards' => 'Regards,',
        'trouble' => "If you're having trouble clicking the \":actionText\" button, copy and paste the URL below\ninto your web browser:",
    ],
];
