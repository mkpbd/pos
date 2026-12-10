<?php

namespace App\Modules\Products\Application\Actions;

use App\Modules\Products\Infrastructure\Models\Product;
use App\Modules\Products\Infrastructure\Models\ProductImage;
use App\Modules\Shared\Application\Contracts\AuditTrail;
use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Throwable;

/**
 * Product images live on the "public" disk under products/<organization>/ with a random
 * file name; the client-supplied name is kept only as metadata. Files are written before
 * and removed after the database change, so a failed transaction never leaves a record
 * pointing at a missing file.
 */
class ManageProductImages
{
    public const MAX_IMAGES = 8;

    private const DISK = 'public';

    public function __construct(private readonly AuditTrail $audit) {}

    public function add(Product $product, UploadedFile $file): ProductImage
    {
        if ($product->images()->count() >= self::MAX_IMAGES) {
            throw new BusinessRuleViolation('TOO_MANY_IMAGES', 'A product can have at most '.self::MAX_IMAGES.' images.');
        }

        // Extension from the detected MIME type, never from the client file name.
        $extension = $file->guessExtension() ?? 'bin';
        $path = $file->storeAs("products/{$product->organization_id}", Str::uuid7().'.'.$extension, self::DISK);

        try {
            return DB::transaction(function () use ($product, $file, $path) {
                $image = $product->images()->create([
                    'organization_id' => $product->organization_id,
                    'path' => $path,
                    'original_name' => mb_substr($file->getClientOriginalName(), 0, 255),
                    'mime_type' => (string) $file->getMimeType(),
                    'size' => (int) $file->getSize(),
                    'sort_order' => (int) $product->images()->max('sort_order') + 1,
                ]);
                $this->audit->record('product.image_added', $product, context: ['image_id' => $image->id]);

                return $image;
            });
        } catch (Throwable $e) {
            Storage::disk(self::DISK)->delete($path);
            throw $e;
        }
    }

    /**
     * Put the product's images in the given order; the first is the main picture (lists, till,
     * web shop). The ids must be exactly the product's images, each once.
     *
     * @param  list<string>  $imageIds
     */
    public function reorder(Product $product, array $imageIds): void
    {
        DB::transaction(function () use ($product, $imageIds) {
            // Locked so an upload or removal running at the same time cannot slip past the check.
            $current = $product->images()->lockForUpdate()->pluck('id')->all();
            $given = array_values(array_unique($imageIds));
            if (count($given) !== count($imageIds) || count($given) !== count($current) || array_diff($given, $current) !== []) {
                throw new BusinessRuleViolation('IMAGE_ORDER_MISMATCH', "The list must name each of the product's images once.");
            }

            foreach ($given as $position => $id) {
                $product->images()->whereKey($id)->update(['sort_order' => $position + 1]);
            }
            $this->audit->record('product.images_reordered', $product, context: ['image_ids' => $given]);
        });
    }

    public function remove(Product $product, ProductImage $image): void
    {
        DB::transaction(function () use ($product, $image) {
            $image->delete();
            $this->audit->record('product.image_removed', $product, context: ['image_id' => $image->id]);
        });

        Storage::disk(self::DISK)->delete($image->path);
    }
}
