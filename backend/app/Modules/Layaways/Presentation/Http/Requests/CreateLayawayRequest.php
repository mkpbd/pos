<?php

namespace App\Modules\Layaways\Presentation\Http\Requests;

use App\Modules\Pos\Presentation\Http\Requests\CartRequest;

/**
 * LAY1: the till's cart laid away — the cart as for pricing, the due date and the first deposits.
 */
class CreateLayawayRequest extends CartRequest
{
    public function rules(): array
    {
        return [
            ...parent::rules(),
            'customer_id' => ['required', 'uuid'],
            'due_date' => ['required', 'date_format:Y-m-d'],
            ...TendersRules::for('payments', false),
        ];
    }
}
