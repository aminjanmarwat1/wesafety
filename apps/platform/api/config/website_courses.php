<?php

declare(strict_types=1);

/*
 * Stage 1.3.12 — the website course catalogue (docs/architecture/PHASE_1_3_12_IMPLEMENTATION_REPORT.md).
 *
 * website_courses.json is GENERATED from the public website by apps/website/build-course-catalogue.cjs; never edit
 * it by hand. It lists the courses a website enquiry form can name (their website ref, English and Vietnamese
 * titles, how the website registers them) and the fees the website publishes. It holds no platform course ids:
 * the Super Admin links website courses to existing platform courses in the platform (website_course_map).
 * A missing or unreadable file means an empty catalogue: enquiries are then kept with their course name only.
 */

$file = __DIR__ . '/website_courses.json';
$data = is_file($file) ? json_decode((string) file_get_contents($file), true) : null;

return is_array($data) && isset($data['courses']) && is_array($data['courses'])
    ? $data
    : ['version' => 0, 'courses' => [], 'formatLabels' => []];
