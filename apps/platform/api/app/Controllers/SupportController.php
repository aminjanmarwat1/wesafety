<?php

declare(strict_types=1);

namespace App\Controllers;

use App\Core\Request;
use App\Responses\ApiResponse;
use App\Services\HelpService;
use App\Services\SupportService;

/**
 * Help & Support: the user's Help settings, their own support requests, and the staff inbox.
 * Who may see what is decided in SupportService from the session (never from ids in the request).
 */
final class SupportController
{
    public function meta(Request $request): void
    {
        ApiResponse::success(HelpService::meta($request), 'Help retrieved successfully.');
    }

    public function mine(Request $request): void
    {
        ApiResponse::success(SupportService::mine($request), 'Support requests retrieved successfully.');
    }

    public function create(Request $request): void
    {
        ApiResponse::success(SupportService::create($request), 'Support request sent.', 201);
    }

    public function show(Request $request): void
    {
        ApiResponse::success(SupportService::ownDetail($request, $request->params['id']), 'Support request retrieved successfully.');
    }

    public function followUp(Request $request): void
    {
        ApiResponse::success(SupportService::followUp($request, $request->params['id']), 'Message sent.');
    }

    public function resolve(Request $request): void
    {
        ApiResponse::success(SupportService::resolveOwn($request, $request->params['id']), 'Support request resolved.');
    }

    public function inbox(Request $request): void
    {
        ApiResponse::success(SupportService::inbox($request), 'Support inbox retrieved successfully.');
    }

    public function inboxShow(Request $request): void
    {
        ApiResponse::success(SupportService::inboxDetail($request, $request->params['id']), 'Support request retrieved successfully.');
    }

    public function reply(Request $request): void
    {
        ApiResponse::success(SupportService::reply($request, $request->params['id']), 'Reply sent.');
    }

    public function note(Request $request): void
    {
        ApiResponse::success(SupportService::note($request, $request->params['id']), 'Internal note added.');
    }

    public function status(Request $request): void
    {
        ApiResponse::success(SupportService::setStatus($request, $request->params['id']), 'Status updated.');
    }

    public function attach(Request $request): void
    {
        ApiResponse::success(SupportService::attach($request, $request->params['id']), 'File attached.', 201);
    }

    public function download(Request $request): void
    {
        SupportService::download($request, $request->params['id']);
    }
}
