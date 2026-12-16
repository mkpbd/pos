<?php

namespace App\Modules\Cms\Application\Ai;

use App\Modules\Shared\Application\Contracts\AuditTrail;
use App\Modules\Shared\Application\Contracts\DocumentLetterhead;
use App\Modules\Shared\Application\Contracts\HtmlSanitizer;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;

/**
 * CE3: AI help in the page and blog editors. Nothing is saved: the editor shows the result and
 * staff decide to use it, then save as usual.
 *  - `write`: a new text (HTML) from the title and a brief, in English or Bangla;
 *  - `improve`: the text (HTML) with better wording, its pictures, buttons and boxes untouched;
 *  - `translate`: the English title, text and search texts in Bangla.
 * Usage feature `content_writer` (monthly AI budget); audited (`cms.ai_written`) with the task and
 * counts only, never the texts.
 */
class WriteContentTexts
{
    public const FEATURE = 'content_writer';

    public const TASKS = ['write', 'improve', 'translate'];

    /** Bounds of what one call may rewrite or translate. */
    public const MAX_PIECES = 200;

    public const MAX_CHARACTERS = 20000;

    /** The plain fields `translate` takes, with their limits (the page's and blog post's base fields). */
    public const PLAIN_FIELDS = ['title' => 160, 'excerpt' => 300, 'seo_title' => 160, 'seo_description' => 300];

    public function __construct(
        private readonly ContentTextWriter $writer,
        private readonly HtmlSanitizer $sanitizer,
        private readonly TenantContext $tenant,
        private readonly DocumentLetterhead $letterhead,
        private readonly AuditTrail $audit,
    ) {}

    /**
     * @param  array{task: string, language?: ?string, title?: ?string, brief?: ?string, html?: ?string, excerpt?: ?string, seo_title?: ?string, seo_description?: ?string, tone?: ?string, length?: ?string}  $input  validated
     * @return array<string, ?string> write / improve: {html}; translate: the Bangla of each field sent
     */
    public function __invoke(array $input, ?string $userId): array
    {
        $organizationId = $this->tenant->requireOrganization();
        $task = $input['task'];
        $language = $input['language'] ?? 'en';
        $tone = $input['tone'] ?? 'friendly';

        if ($task === 'write') {
            $title = trim((string) ($input['title'] ?? ''));
            $brief = trim((string) ($input['brief'] ?? ''));
            if ($title === '' && $brief === '') {
                throw new BusinessRuleViolation('NOTHING_TO_WRITE', 'Give the page a title or say what it should be about.');
            }
            $shop = $this->letterhead->forOrganization($organizationId)['name'];
            $result = $this->writer->write($organizationId, $userId, self::FEATURE, $shop, $title, $brief, $language, $tone, $input['length'] ?? 'medium');
            if ($result['status'] !== 'ok') {
                throw self::unavailable($result['status']);
            }
            $this->audited($task, $language, 1);

            return ['html' => $result['html']];
        }

        // improve / translate: the text's pieces, after the plain fields (translate only).
        $plain = [];
        if ($task === 'translate') {
            foreach (array_keys(self::PLAIN_FIELDS) as $field) {
                $value = trim((string) ($input[$field] ?? ''));
                if ($value !== '') {
                    $plain[$field] = htmlspecialchars($value, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
                }
            }
        }
        $html = $this->sanitizer->clean((string) ($input['html'] ?? ''));
        $segments = $html !== '' ? new HtmlSegments($html) : null;
        $pieces = [...array_values($plain), ...($segments?->pieces() ?? [])];
        if ($pieces === []) {
            throw new BusinessRuleViolation('NOTHING_TO_WRITE', $task === 'translate' ? 'There is no English text to translate yet.' : 'There is no text to improve yet.');
        }
        if (count($pieces) > self::MAX_PIECES || array_sum(array_map('mb_strlen', $pieces)) > self::MAX_CHARACTERS) {
            throw new BusinessRuleViolation('TEXT_TOO_LONG_FOR_AI', 'This text is too long for the AI writer in one go. Shorten it or split it into parts.');
        }

        $result = $this->writer->rewrite($organizationId, $userId, self::FEATURE, $task, $pieces, $language, $tone);
        if ($result['status'] !== 'ok') {
            throw self::unavailable($result['status']);
        }

        $answer = [];
        $index = 0;
        foreach (array_keys($plain) as $field) {
            $text = trim(html_entity_decode(strip_tags($result['pieces'][$index++]), ENT_QUOTES | ENT_HTML5, 'UTF-8'));
            $answer[$field] = $text === '' ? null : mb_substr($text, 0, self::PLAIN_FIELDS[$field]);
        }
        if ($segments !== null) {
            $rebuilt = $this->sanitizer->clean($segments->rebuild(array_slice($result['pieces'], $index)));
            $answer['html'] = $rebuilt === '' ? null : $rebuilt;
        }
        $this->audited($task, $task === 'translate' ? 'bn' : $language, count($pieces));

        return $answer;
    }

    private function audited(string $task, string $language, int $pieces): void
    {
        $this->audit->record('cms.ai_written', null, [], [], ['task' => $task, 'language' => $language, 'pieces' => $pieces]);
    }

    /**
     * 422 AI_UNAVAILABLE with `details.reason` (disabled | budget_exceeded | unavailable |
     * refused | empty | invalid) and a message in plain words.
     */
    public static function unavailable(string $reason): BusinessRuleViolation
    {
        $message = match ($reason) {
            'disabled' => 'AI writing is turned off for your store.',
            'budget_exceeded' => 'Your store has used this month\'s AI budget.',
            'refused' => 'The AI writer could not write this. Try a different brief.',
            'empty', 'invalid' => 'The AI writer did not return a usable text. Try again.',
            default => 'The AI writer is not available right now. Try again later.',
        };

        return new BusinessRuleViolation('AI_UNAVAILABLE', $message, ['reason' => $reason]);
    }
}
