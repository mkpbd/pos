<?php

namespace App\Modules\Accounting;

use App\Modules\Accounting\Application\Contracts\FiscalCalendar;
use App\Modules\Accounting\Application\Contracts\JournalPoster;
use App\Modules\Accounting\Application\Posting\PostingRule;
use App\Modules\Accounting\Application\Posting\PostingRules;
use App\Modules\Accounting\Application\Services\AccountingSettings;
use App\Modules\Accounting\Application\Services\QueuedJournalPoster;
use App\Modules\Accounting\Infrastructure\Console\PostJournalsCommand;
use App\Modules\Shared\Infrastructure\Providers\ModuleServiceProvider;
use ReflectionClass;

/**
 * ACC1: double-entry books. Owns the chart of accounts, journals (append-only, balanced in code
 * and by a deferred PostgreSQL constraint trigger), opening balances and the accounting
 * settings. Source modules call JournalPoster::queue() once when a document becomes final; the
 * posting rules (one class per source type in Application/Posting or Application/Posting/Rules,
 * discovered here — no registration needed) read
 * the source documents read-only, like Reports does.
 */
class AccountingServiceProvider extends ModuleServiceProvider
{
    public function register(): void
    {
        $this->app->bind(JournalPoster::class, QueuedJournalPoster::class);
        $this->app->bind(FiscalCalendar::class, AccountingSettings::class);
        $this->app->singleton(PostingRules::class, fn ($app) => new PostingRules(
            array_map(fn (string $class) => $app->make($class), self::ruleClasses()),
        ));
    }

    public function boot(): void
    {
        parent::boot();

        if ($this->app->runningInConsole()) {
            $this->commands([PostJournalsCommand::class]);
        }
    }

    /**
     * Every concrete PostingRule in Application/Posting/Rules.
     *
     * @return list<class-string<PostingRule>>
     */
    public static function ruleClasses(): array
    {
        $classes = [];
        foreach (['Application\\Posting', 'Application\\Posting\\Rules'] as $namespace) {
            foreach (glob(__DIR__.'/'.str_replace('\\', '/', $namespace).'/*.php') ?: [] as $file) {
                $class = __NAMESPACE__.'\\'.$namespace.'\\'.basename($file, '.php');
                if (class_exists($class) && is_subclass_of($class, PostingRule::class) && (new ReflectionClass($class))->isInstantiable()) {
                    $classes[] = $class;
                }
            }
        }

        return $classes;
    }

    protected function permissions(): array
    {
        return [
            'accounting.view' => 'See the chart of accounts, journals, ledgers and the accounting reports (trial balance, balance sheet, ledger P&L)',
            'accounting.manage' => 'Edit the chart of accounts, post manual and opening journals, reverse manual journals, change accounting settings and re-post',
        ];
    }
}
