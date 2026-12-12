<?php

namespace App\Modules\Layaways\Presentation\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

class LayawaySettingsRequest extends FormRequest
{
    public function rules(): array
    {
        return [
            'is_enabled' => ['required', 'boolean'],
            'min_deposit_percent' => ['required', 'integer', 'min:0', 'max:100'],
            'max_days' => ['required', 'integer', 'min:1', 'max:365'],
            'forfeit_percent' => ['required', 'integer', 'min:0', 'max:100'],
            'reminder_days' => ['required', 'integer', 'min:0', 'max:60'],
        ];
    }
}
