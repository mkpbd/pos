<?php

namespace App\Modules\Media\Application\Contracts;

use App\Modules\Shared\Domain\Exceptions\BusinessRuleViolation;

/**
 * LC1b: makes a picture from a stranger safe to keep: decoded and written anew, so nothing but
 * its pixels survives (no EXIF, no place where it was taken, nothing hidden in the file), upright
 * and no larger than needed. For pictures that do not belong in the media library.
 */
interface PictureCleaner
{
    /**
     * @param  string  $path  a JPEG, PNG or WebP file
     * @return array{bytes: string, mime: string, extension: string, width: int, height: int}
     *
     * @throws BusinessRuleViolation INVALID_IMAGE
     */
    public function clean(string $path, int $maxSide): array;
}
