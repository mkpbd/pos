<?php

namespace App\Modules\Shared\Infrastructure\Notifications;

use Illuminate\Notifications\Messages\MailMessage;
use Illuminate\Support\Facades\App;

/**
 * BN4: a staff e-mail. In English it is Laravel's own mail message; in another language (the
 * recipient's, set by Laravel while the notification is sent) the frame — greeting, "Regards,"
 * and the button help line — comes from lang/{locale}/notifications.php as well.
 */
class StaffMailMessage extends MailMessage
{
    public function __construct()
    {
        if (App::getLocale() !== 'en') {
            $this->markdown = 'mail.staff-notification';
        }
    }
}
