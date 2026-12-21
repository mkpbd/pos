<?php

namespace App\Modules\Promotions\Presentation\Http\Support;

use App\Modules\Promotions\Domain\PromotionChannel;
use App\Modules\Promotions\Infrastructure\Models\Promotion;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use Illuminate\Http\Request;

/**
 * MK-01: promotions have no branch, so one on the till channel applies at every branch's till.
 * Creating, changing or deleting such a promotion (adding or removing the till channel included),
 * and its coupon codes, needs access to every branch (`accessibleBranchIds() === null`): 403
 * `TILL_PROMOTION_FORBIDDEN` otherwise. Online-only promotions are not affected.
 */
final class TillPromotionAccess
{
    public const MESSAGE = 'Only someone with access to every branch can change promotions that apply at the till.';

    /**
     * @param  ?Promotion  $promotion  the stored promotion (null or unsaved when creating)
     * @param  mixed  $channels  the channels sent with the request, if any
     *
     * @throws BusinessRuleViolation TILL_PROMOTION_FORBIDDEN (403)
     */
    public static function assert(Request $request, ?Promotion $promotion, mixed $channels = null): void
    {
        $till = PromotionChannel::Till->value;
        $touchesTill = ($promotion?->exists === true && $promotion->appliesOn(PromotionChannel::Till))
            || (is_array($channels) && in_array($till, $channels, true));

        if ($touchesTill && $request->user()?->accessibleBranchIds() !== null) {
            throw new BusinessRuleViolation('TILL_PROMOTION_FORBIDDEN', self::MESSAGE, [], 403);
        }
    }
}
