<?php

namespace App\Modules\Storefront\Presentation\Http\Requests;

use App\Modules\Storefront\Application\Builder\Templates\ManageBuilderTemplates;
use App\Modules\Storefront\Domain\Builder\ElementRegistry;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

/**
 * B5: "save section as template" — `{name, description?, scope: "section", context, section}`;
 * B23c: `{…, scope: "page", sections}` for a whole page, `category?` (saved or a built-in one).
 * The sections themselves are validated by the builder schema in the action.
 */
class SaveBuilderTemplateRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true;
    }

    /**
     * @return array<string, mixed>
     */
    public function rules(): array
    {
        return [
            'name' => ['required', 'string', 'max:120'],
            'description' => ['sometimes', 'nullable', 'string', 'max:300'],
            'scope' => ['required', Rule::in(['section', 'page'])],
            'context' => ['required', Rule::in(ElementRegistry::CONTEXTS)],
            'section' => ['required_if:scope,section', 'prohibited_if:scope,page', 'array'],
            // B23c: a whole page as a page template.
            'sections' => ['required_if:scope,page', 'prohibited_if:scope,section', 'array', 'list', 'min:1'],
            'sections.*' => ['array'],
            'category' => ['sometimes', 'nullable', 'string', Rule::in(app(ManageBuilderTemplates::class)->categories())],
        ];
    }
}
