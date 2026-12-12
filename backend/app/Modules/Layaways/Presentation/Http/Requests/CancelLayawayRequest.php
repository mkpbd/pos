<?php

namespace App\Modules\Layaways\Presentation\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

class CancelLayawayRequest extends FormRequest
{
    public function rules(): array
    {
        return [
            'reason' => ['required', 'string', 'max:500'],
            'forfeit_amount' => ['nullable', 'decimal:0,2', 'min:0', 'max:9999999999999'],
            ...TendersRules::for('refunds', false),
        ];
    }
}
