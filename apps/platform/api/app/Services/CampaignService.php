<?php
declare(strict_types=1);
namespace App\Services;

use App\Core\Database as DB;
use App\Core\HttpException;
use App\Core\Request;

/** Affiliate-owned grouping of existing referral links; metrics reuse the established reporting model. */
final class CampaignService
{
    private static function owner(Request $request): array
    {
        if (($request->user['role_slug'] ?? '') !== 'affiliate') throw HttpException::forbidden('This campaign view is for affiliate accounts.');
        return AffiliateService::scope($request, 'campaigns.view');
    }

    public static function listing(Request $request): array
    {
        $owner = self::owner($request);
        $page = max(1, (int) $request->query('page', '1'));
        $search = '%' . mb_substr(trim($request->query('search', '') ?? ''), 0, 120) . '%';
        $total = (int) DB::value('SELECT COUNT(*) FROM campaigns WHERE affiliate_id=? AND name LIKE ?', [(int) $owner['id'],$search]);
        $page = min($page, max(1, (int) ceil($total / 20)));
        $rows = DB::all('SELECT * FROM campaigns WHERE affiliate_id=? AND name LIKE ? ORDER BY updated_at DESC,id DESC LIMIT 20 OFFSET ' . (($page - 1) * 20), [(int) $owner['id'],$search]);
        $range = AffiliateService::range($request);
        return ['items' => array_map(static fn ($row) => self::present($row, $range), $rows), 'page' => $page, 'total' => $total,
            'totalPages' => max(1, (int) ceil($total / 20)), 'range' => ['from' => $range[2], 'to' => $range[3]], 'canEdit' => $owner['status'] === 'active'];
    }

    public static function save(Request $request, ?string $id = null): array
    {
        $owner = self::owner($request);
        $name = trim($request->str('name'));
        $description = trim($request->str('description'));
        $status = $request->str('status');
        $codes = $request->input('linkCodes', []);
        $errors = [];
        if ($name === '' || mb_strlen($name) > 120) $errors['name'] = 'Enter a campaign name of 1–120 characters.';
        if (mb_strlen($description) > 2000) $errors['description'] = 'Keep the description under 2,000 characters.';
        if (!in_array($status, ['draft','active','paused','ended'], true)) $errors['status'] = 'Choose a supported campaign status.';
        if (!is_array($codes) || count($codes) > 100 || array_filter($codes, static fn ($code) => !is_string($code) || !preg_match('/^[a-z0-9-]{3,30}$/i', $code))) $errors['linkCodes'] = 'Choose supported referral links.';
        if ($errors) throw HttpException::validation($errors);
        $codes = array_values(array_unique(array_map('strtoupper', $codes)));
        if ($id !== null && !ctype_digit($id)) throw HttpException::notFound('Campaign not found.');
        $key = DB::transaction(function () use ($request, $owner, $id, $name, $description, $status, $codes): int {
            // Serializes membership changes for this affiliate. A stale status cannot authorize a write.
            $fresh = DB::first('SELECT id,status FROM affiliates WHERE id=? FOR UPDATE', [(int) $owner['id']]);
            if (!$fresh || $fresh['status'] !== 'active') throw HttpException::forbidden('Only active affiliates can change campaigns.');
            $key = $id === null ? null : (int) $id;
            if ($key !== null && !DB::first('SELECT id FROM campaigns WHERE id=? AND affiliate_id=? FOR UPDATE', [$key,(int) $owner['id']])) throw HttpException::notFound('Campaign not found.');
            if ($key === null && (int) DB::value('SELECT COUNT(*) FROM campaigns WHERE affiliate_id=?', [(int) $owner['id']]) >= 100) throw HttpException::validation(['name' => 'The campaign limit of 100 has been reached.']);
            $links = [];
            if ($codes) {
                $placeholders = implode(',', array_fill(0, count($codes), '?'));
                $links = DB::all("SELECT id,code,is_default,campaign_id FROM affiliate_links WHERE affiliate_id=? AND code IN ({$placeholders}) ORDER BY id FOR UPDATE", [(int) $owner['id'], ...$codes]);
                if (count($links) !== count($codes) || array_filter($links, static fn ($link) => (int) $link['is_default'] === 1)) throw HttpException::validation(['linkCodes' => 'Choose your own non-default referral links.']);
                foreach ($links as $link) {
                    if ($link['campaign_id'] !== null && (int) $link['campaign_id'] !== $key) throw new HttpException(409, 'A selected link already belongs to another campaign. Remove it there first.', null, 'campaign_link_in_use');
                }
            }
            $now = DB::now();
            if ($key === null) {
                DB::query('INSERT INTO campaigns (affiliate_id,name,slug,description,status,created_at,updated_at) VALUES (?,?,?,?,?,?,?)', [(int) $owner['id'],$name,'campaign-' . bin2hex(random_bytes(16)),$description,$status,$now,$now]);
                $key = DB::lastId();
            } else {
                DB::query('UPDATE campaigns SET name=?,description=?,status=?,updated_at=? WHERE id=?', [$name,$description,$status,$now,$key]);
                DB::query('UPDATE affiliate_links SET campaign_id=NULL WHERE campaign_id=? AND affiliate_id=?', [$key,(int) $owner['id']]);
            }
            foreach ($links as $link) DB::query('UPDATE affiliate_links SET campaign_id=? WHERE id=? AND affiliate_id=?', [$key,(int) $link['id'],(int) $owner['id']]);
            ActivityLogger::log($request, $id === null ? 'campaigns.created' : 'campaigns.updated', 'Saved own affiliate campaign grouping', $key,
                ['status' => $status, 'linkCount' => count($links)], null, 'campaign');
            return $key;
        });
        return self::present(DB::first('SELECT * FROM campaigns WHERE id=? AND affiliate_id=?', [$key,(int) $owner['id']]), AffiliateService::range($request));
    }

    private static function present(array $row, array $range): array
    {
        $links = DB::all('SELECT id,code,name,status FROM affiliate_links WHERE campaign_id=? AND affiliate_id=? ORDER BY id', [(int) $row['id'],(int) $row['affiliate_id']]);
        $stats = AffiliateLinkService::stats(array_map(static fn ($link) => (int) $link['id'], $links), $range[0], $range[1]);
        $totals = ['clicks' => 0, 'referrals' => 0, 'conversions' => 0, 'orders' => 0, 'revenue' => 0.0, 'commission' => 0.0];
        foreach ($stats as $one) foreach ($totals as $key => $value) $totals[$key] += $one[$key];
        return ['id' => (string) $row['id'], 'name' => $row['name'], 'description' => (string) ($row['description'] ?? ''), 'status' => $row['status'],
            'links' => array_map(static fn ($link) => ['code' => $link['code'], 'name' => $link['name'], 'status' => $link['status']], $links),
            'stats' => $totals, 'updatedAt' => AuthService::iso($row['updated_at'])];
    }
}
