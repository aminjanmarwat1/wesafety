<?php

declare(strict_types=1);

namespace App\Helpers;

/**
 * Collects bound values for one query under generated names (:b1, :b2…). PDO with native
 * prepares refuses a named placeholder used twice, and report queries repeat the same filter
 * in several sub-queries — every use gets its own name.
 */
final class SqlParams
{
    /** @var array<string, mixed> */
    private array $values = [];

    public function add(mixed $value): string
    {
        $key = 'b' . (count($this->values) + 1);
        $this->values[$key] = $value;
        return ':' . $key;
    }

    /** "col IN (:b1, :b2)" for a non-empty list. @param list<mixed> $values */
    public function in(array $values): string
    {
        return '(' . implode(', ', array_map(fn ($v) => $this->add($v), $values)) . ')';
    }

    /** @return array<string, mixed> */
    public function all(): array
    {
        return $this->values;
    }
}
