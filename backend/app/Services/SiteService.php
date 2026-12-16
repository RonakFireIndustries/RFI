<?php

namespace App\Services;

use App\Models\Site;

class SiteService
{
    public function listSites(array $filters = [], $perPage = 15)
    {
        $query = Site::query();

        if (!empty($filters['search'])) {
            $search = $filters['search'];
            $query->where(function ($q) use ($search) {
                $q->where('name', 'like', '%' . $search . '%')
                  ->orWhere('code', 'like', '%' . $search . '%');
            });
        }

        if (!empty($filters['status'])) {
            $query->where('status', $filters['status']);
        }

        return $query->orderByDesc('id')->paginate($perPage);
    }

    public function createSite(array $data): Site
    {
        return Site::create($data);
    }

    public function updateSite(Site $site, array $data): Site
    {
        $site->update($data);
        return $site;
    }

    public function deleteSite(Site $site): void
    {
        $site->delete();
    }
}
