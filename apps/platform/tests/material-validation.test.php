<?php
declare(strict_types=1);
require dirname(__DIR__).'/api/app/Core/HttpException.php';
require dirname(__DIR__).'/api/app/Services/MaterialService.php';
$png = base64_decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jrXkAAAAASUVORK5CYII=',true);
$pdf = "%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n";
$passed = 0;
foreach ([['image/png',$png],['application/pdf',$pdf]] as [$mime,$bytes]) {
    $result = App\Services\MaterialService::decode('data:'.$mime.';base64,'.base64_encode($bytes));
    if ($result['mime'] !== $mime || $result['bytes'] !== $bytes) throw new RuntimeException('Supported bytes changed.');
    $passed++;
}
foreach (['', 'data:text/html;base64,'.base64_encode('<script>alert(1)</script>'),
    'data:image/svg+xml;base64,'.base64_encode('<svg/>'),
    'data:image/png;base64,'.base64_encode('<?php echo 1; ?>'),
    'data:application/pdf;base64,'.base64_encode($png),
    'data:image/jpeg;base64,'.base64_encode($png),
    'data:image/png;base64,AAAA=',
    'data:application/pdf;base64,'.base64_encode($pdf.str_repeat(' ',App\Services\MaterialService::MAX_BYTES))] as $invalid) {
    try { App\Services\MaterialService::decode($invalid); throw new RuntimeException('Unsupported upload accepted.'); }
    catch (App\Core\HttpException $error) { if ($error->status !== 422 || !isset($error->errors['file'])) throw $error; }
    $passed++;
}
echo "$passed material content validation checks passed\n";
