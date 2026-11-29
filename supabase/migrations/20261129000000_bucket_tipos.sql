-- Comprobantes: el bucket acepta solo fotos y PDF (máx. 8 MB), además de la revisión que ya hace el servidor.
update storage.buckets
set allowed_mime_types = array['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'image/gif', 'application/pdf'],
    file_size_limit = 8388608
where id = 'comprobantes';
