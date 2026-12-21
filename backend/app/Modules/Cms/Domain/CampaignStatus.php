<?php

namespace App\Modules\Cms\Domain;

/**
 * BD2b: a newsletter campaign is edited as a draft and sent once. CM-01: a send whose job
 * failed is `failed` and can be resumed.
 */
enum CampaignStatus: string
{
    case Draft = 'draft';
    /** Sending started; the background job is mailing the subscribers. */
    case Sending = 'sending';
    case Sent = 'sent';
    /** CM-01: the sending job failed; Resume continues after the last subscriber reached. */
    case Failed = 'failed';
}
