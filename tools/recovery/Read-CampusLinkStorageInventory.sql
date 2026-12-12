select current_database() as database_name,
  (select count(*) from storage.objects where archived_at is not null or is_delete_marker) as unsupported_versions,
  (select count(*) from storage.buckets) as bucket_count,
  (select count(*) from storage.objects where archived_at is null and not is_delete_marker) as object_count,
  (select coalesce(jsonb_agg(to_jsonb(b) order by b.id), '[]'::jsonb)
   from (select id, name, public, file_size_limit, allowed_mime_types, owner, owner_id,
                versioning_status, lifecycle_configuration, type from storage.buckets) b) as buckets,
  (select coalesce(jsonb_agg(to_jsonb(o) order by o.bucket_id, o.name), '[]'::jsonb)
   from (select bucket_id, name, owner, owner_id, version,
                metadata->>'size' as byte_size, metadata->>'mimetype' as mime_type,
                metadata->>'eTag' as etag, metadata->>'cacheControl' as cache_control
         from storage.objects where archived_at is null and not is_delete_marker) o) as objects;
