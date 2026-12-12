<?php

namespace App\Modules\Webhooks\Presentation\Http\Requests;

use App\Modules\Webhooks\Domain\WebhookEvents;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

/**
 * WH1: an endpoint's address, note, events and on/off. On create the address and at least one
 * event are required; on update every field is optional. Whether the address is reachable
 * (https, public host) is checked by the action.
 */
class SaveWebhookEndpointRequest extends FormRequest
{
    public function rules(): array
    {
        $required = $this->isMethod('POST') ? 'required' : 'sometimes';

        return [
            'url' => [$required, 'string', 'max:2048', 'url:https,http'],
            'description' => ['sometimes', 'nullable', 'string', 'max:200'],
            'events' => [$required, 'array', 'min:1', 'max:'.count(WebhookEvents::keys())],
            'events.*' => ['required', 'string', 'distinct', Rule::in(WebhookEvents::keys())],
            'is_active' => ['sometimes', 'boolean'],
        ];
    }
}
