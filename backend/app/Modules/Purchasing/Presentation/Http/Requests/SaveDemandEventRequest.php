<?php

namespace App\Modules\Purchasing\Presentation\Http\Requests;

use Illuminate\Foundation\Http\FormRequest;

/**
 * POST (create) and PUT (update) of a demand event (SC8). `category_ids` null or empty = all
 * categories. The uplift is a percentage of the forecast daily demand (−90 … 500).
 */
class SaveDemandEventRequest extends FormRequest
{
    public function rules(): array
    {
        return [
            'name' => ['required', 'string', 'max:100'],
            'starts_on' => ['required', 'date_format:Y-m-d'],
            'ends_on' => ['required', 'date_format:Y-m-d', 'after_or_equal:starts_on'],
            'uplift_percent' => ['required', 'numeric', 'decimal:0,2', 'min:-90', 'max:500'],
            'category_ids' => ['sometimes', 'nullable', 'array', 'max:100'],
            'category_ids.*' => ['required', 'uuid'],
            'notes' => ['sometimes', 'nullable', 'string', 'max:500'],
        ];
    }
}
