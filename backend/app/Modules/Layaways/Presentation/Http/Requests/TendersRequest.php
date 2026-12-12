<?php

namespace App\Modules\Layaways\Presentation\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/**
 * LAY1: a further deposit (`required`) or the pickup payment (`present`: nothing left to pay is fine).
 */
class TendersRequest extends FormRequest
{
    public function rules(): array
    {
        return [
            ...TendersRules::for('payments', $this->routeIs('layaways.deposits')),
            'sold_by_user_id' => ['sometimes', 'nullable', 'uuid'],
        ];
    }
}
