<?php

namespace App\Modules\Authentication\Presentation\Http\Controllers;

use App\Modules\Authentication\Application\Actions\ChangeLocale;
use App\Modules\Shared\Application\Localization\LocaleContext;
use App\Modules\Shared\Infrastructure\Http\Responses\ApiResponse;
use App\Modules\Users\Infrastructure\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

class ProfileLocaleController
{
    /**
     * Change own admin language
     *
     * BN1: `{locale: en | bn}`. The admin and the server's validation messages use it from the
     * next request on. Answers `{locale}`.
     */
    public function __invoke(Request $request, ChangeLocale $change): JsonResponse
    {
        $data = $request->validate(['locale' => ['required', 'string', Rule::in(LocaleContext::SUPPORTED)]]);

        /** @var User $user */
        $user = $request->user();
        $change($user, $data['locale']);

        return ApiResponse::success(['locale' => $user->locale]);
    }
}
