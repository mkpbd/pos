<?php

namespace App\Modules\Storefront\Infrastructure\Console;

use App\Modules\Shared\Application\Localization\LocaleContext;
use App\Modules\Shared\Application\Tenancy\TenantContext;
use App\Modules\Storefront\Application\Builder\BuilderPages;
use App\Modules\Storefront\Application\Builder\PrepareBuilderContent;
use App\Modules\Storefront\Domain\Builder\InvalidBuilderDocument;
use App\Modules\Storefront\Infrastructure\Models\BuilderDocument;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;
use Throwable;

/**
 * R4: read-only check of every live store builder document (pages, header, footer, zones,
 * popups, global sections, product layouts). Each published version must still pass today's
 * save rules (PrepareBuilderContent) and render the way the storefront API serves it
 * (BuilderPages::renderDocument, published), in English and Bangla. Runs in a READ ONLY
 * transaction that is rolled back, so it can never change data; a render path that tries to
 * write fails the check. The storefront cache is an in-memory store for the run (the database
 * cache store would write).
 *
 * `--dump=<dir>` writes each render payload as JSON (`{document, locale, payload}`) for the
 * storefront's own renderer (frontend `live-pages.check.test.tsx`, BUILDER_LIVE_DUMP=<dir>).
 * Exit code 1 when any document fails.
 */
class CheckLiveBuilderCommand extends Command
{
    protected $signature = 'storefront:builder-check-live
        {--organization= : Only this organization (id)}
        {--dump= : Folder to write the render payloads to}';

    protected $description = 'Check (read-only) that every live store builder page passes the save rules and renders';

    public function handle(TenantContext $tenant, LocaleContext $locale): int
    {
        // Cache reads and writes go to memory, not the (database) cache store: no writes, and no stale hits.
        config(['cache.default' => 'array']);
        $this->laravel->forgetInstance('cache.store');
        $pages = $this->laravel->make(BuilderPages::class);
        $prepare = $this->laravel->make(PrepareBuilderContent::class);

        $dump = $this->option('dump');
        if (is_string($dump) && $dump !== '' && ! is_dir($dump) && ! mkdir($dump, 0775, true)) {
            $this->error("Cannot create {$dump}.");

            return self::FAILURE;
        }

        $checked = 0;
        $failures = [];
        $written = 0;
        DB::beginTransaction();
        try {
            DB::statement('SET TRANSACTION READ ONLY');
            $documents = BuilderDocument::query()->withoutGlobalScope('organization')
                ->whereIn('kind', BuilderDocument::BUILDER_KINDS)
                ->whereNotNull('published_version_id')
                ->when($this->option('organization'), fn ($q, $id) => $q->where('organization_id', $id))
                ->orderBy('organization_id')->orderBy('kind')->orderBy('key')
                ->get();

            foreach ($documents as $document) {
                $checked++;
                $label = sprintf('%s "%s" (%s)', $document->kind, $document->key, $document->id);
                // A savepoint per document: an SQL error (a write in the read-only transaction, say)
                // aborts only this document's part, and the next ones still run.
                DB::beginTransaction();
                try {
                    $problem = $tenant->runAs($document->organization_id, function () use ($document, $pages, $prepare, $locale, $dump, &$written): ?string {
                        $document->load('publishedVersion');
                        $version = $document->publishedVersion;
                        if ($version === null) {
                            return 'its live version is missing';
                        }
                        try {
                            $prepare($version->content, $document->contentContext(), $document->isGlobal());
                        } catch (InvalidBuilderDocument $e) {
                            return 'save rules: '.json_encode(array_slice($e->errors, 0, 3), JSON_UNESCAPED_UNICODE);
                        }
                        foreach (LocaleContext::SUPPORTED as $lang) {
                            $payload = $locale->runAs($lang, fn () => $pages->renderDocument($document, 'published'));
                            if ($payload === null) {
                                return "render ({$lang}): nothing rendered";
                            }
                            if (is_string($dump) && $dump !== '') {
                                $file = sprintf('%s/%s-%s-%s.%s.json', rtrim($dump, '/\\'), $document->organization_id, $document->kind, preg_replace('/[^a-z0-9_-]+/i', '_', $document->key), $lang);
                                $meta = ['id' => $document->id, 'organization_id' => $document->organization_id, 'kind' => $document->kind, 'key' => $document->key, 'title' => $document->title];
                                file_put_contents($file, json_encode(['document' => $meta, 'locale' => $lang, 'payload' => $payload], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT));
                                $written++;
                            }
                        }

                        return null;
                    });
                } catch (Throwable $e) {
                    $problem = $e::class.': '.$e->getMessage();
                } finally {
                    DB::rollBack();
                }
                if ($problem !== null) {
                    $failures[] = "{$label}: {$problem}";
                }
            }
        } catch (Throwable $e) {
            $failures[] = $e::class.': '.$e->getMessage();
        } finally {
            DB::rollBack();
        }

        foreach ($failures as $failure) {
            $this->error($failure);
        }
        $this->info(sprintf('Checked %d live document(s): %d passed, %d failed.%s', $checked, $checked - count($failures), count($failures), $written > 0 ? " Wrote {$written} payload(s) to {$dump}." : ''));

        return $failures === [] ? self::SUCCESS : self::FAILURE;
    }
}
