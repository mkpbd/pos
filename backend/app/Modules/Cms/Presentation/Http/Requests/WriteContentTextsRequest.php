<?php

namespace App\Modules\Cms\Presentation\Http\Requests;

use App\Modules\Cms\Application\Ai\ContentTextWriter;
use App\Modules\Cms\Application\Ai\WriteContentTexts;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;

/**
 * CE3: what the AI should do with a page or blog text (write, improve, translate).
 */
class WriteContentTextsRequest extends FormRequest
{
    /**
     * @return array<string, list<mixed>>
     */
    public function rules(): array
    {
        return [
            'task' => ['required', Rule::in(WriteContentTexts::TASKS)],
            'language' => ['sometimes', 'nullable', Rule::in(ContentTextWriter::LANGUAGES)],
            'title' => ['sometimes', 'nullable', 'string', 'max:160'],
            'brief' => ['sometimes', 'nullable', 'string', 'max:1000'],
            'html' => ['sometimes', 'nullable', 'string', 'max:200000'],
            'excerpt' => ['sometimes', 'nullable', 'string', 'max:300'],
            'seo_title' => ['sometimes', 'nullable', 'string', 'max:160'],
            'seo_description' => ['sometimes', 'nullable', 'string', 'max:300'],
            'tone' => ['sometimes', 'nullable', Rule::in(ContentTextWriter::TONES)],
            'length' => ['sometimes', 'nullable', Rule::in(ContentTextWriter::LENGTHS)],
        ];
    }
}
