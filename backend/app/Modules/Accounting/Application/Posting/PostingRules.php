<?php

namespace App\Modules\Accounting\Application\Posting;

use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;

/**
 * ACC1: the registry of posting rules, one per source type. Every concrete PostingRule class in
 * Application/Posting or Application/Posting/Rules is discovered by AccountingServiceProvider.
 */
final class PostingRules
{
    /** @var array<string, PostingRule> */
    private array $rules = [];

    /**
     * @param  iterable<PostingRule>  $rules
     */
    public function __construct(iterable $rules = [])
    {
        foreach ($rules as $rule) {
            $this->add($rule);
        }
    }

    public function add(PostingRule $rule): void
    {
        $this->rules[$rule->sourceType()] = $rule;
    }

    public function has(string $sourceType): bool
    {
        return isset($this->rules[$sourceType]);
    }

    public function get(string $sourceType): PostingRule
    {
        return $this->rules[$sourceType]
            ?? throw new BusinessRuleViolation('POSTING_RULE_UNKNOWN', "No posting rule for source type \"{$sourceType}\".");
    }

    /** @return array<string, PostingRule> */
    public function all(): array
    {
        return $this->rules;
    }
}
