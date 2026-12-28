package s3

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"

	"github.com/aws/aws-sdk-go-v2/aws"
	awsconfig "github.com/aws/aws-sdk-go-v2/config"
	"github.com/aws/aws-sdk-go-v2/credentials"
	"github.com/aws/aws-sdk-go-v2/service/s3"
	"github.com/aws/aws-sdk-go-v2/service/s3/types"
	"github.com/walnuts1018/postfix-jmap/internal/storage/postgres"
)

// Store implements Content-Addressable Blob storage backed by SeaweedFS (S3 API).
type Store struct {
	client *s3.Client
	bucket string
}

// Config configures the S3-compatible SeaweedFS client.
type Config struct {
	Endpoint        string
	Region          string
	Bucket          string
	AccessKeyID     string
	SecretAccessKey string
	UsePathStyle    bool
}

// NewStore creates a Store connected to an S3-compatible endpoint.
func NewStore(ctx context.Context, cfg Config) (*Store, error) {
	if cfg.Bucket == "" {
		return nil, errors.New("S3 bucket is required")
	}
	region := cfg.Region
	if region == "" {
		region = "us-east-1"
	}

	opts := []func(*awsconfig.LoadOptions) error{
		awsconfig.WithRegion(region),
	}
	if cfg.AccessKeyID != "" || cfg.SecretAccessKey != "" {
		opts = append(opts, awsconfig.WithCredentialsProvider(
			credentials.NewStaticCredentialsProvider(cfg.AccessKeyID, cfg.SecretAccessKey, ""),
		))
	}

	awsCfg, err := awsconfig.LoadDefaultConfig(ctx, opts...)
	if err != nil {
		return nil, fmt.Errorf("load aws config: %w", err)
	}

	client := s3.NewFromConfig(awsCfg, func(o *s3.Options) {
		o.UsePathStyle = cfg.UsePathStyle
		if cfg.Endpoint != "" {
			o.BaseEndpoint = aws.String(cfg.Endpoint)
		}
	})

	return &Store{
		client: client,
		bucket: cfg.Bucket,
	}, nil
}

// ObjectKey returns the prefix-sharded CAS key: blobs/<xx>/<hex_sha256>.
func ObjectKey(hexDigest string) string {
	if len(hexDigest) < 2 {
		return "blobs/" + hexDigest
	}
	return "blobs/" + hexDigest[:2] + "/" + hexDigest
}

// Digest returns the SHA-256 hex digest used as the CAS object identity.
func Digest(data []byte) string {
	sum := sha256.Sum256(data)
	return hex.EncodeToString(sum[:])
}

// Put writes data idempotently using its SHA-256 hex digest and returns the digest and size.
func (s *Store) Put(ctx context.Context, data []byte, contentType string) (string, int64, error) {
	digest := Digest(data)
	key := ObjectKey(digest)
	size := int64(len(data))

	// Check existence before uploading to avoid rewriting immutable CAS objects.
	_, err := s.client.HeadObject(ctx, &s3.HeadObjectInput{
		Bucket: aws.String(s.bucket),
		Key:    aws.String(key),
	})
	if err == nil {
		return digest, size, nil
	}

	if contentType == "" {
		contentType = "application/octet-stream"
	}
	_, err = s.client.PutObject(ctx, &s3.PutObjectInput{
		Bucket:      aws.String(s.bucket),
		Key:         aws.String(key),
		Body:        bytes.NewReader(data),
		ContentType: aws.String(contentType),
	})
	if err != nil {
		return "", 0, fmt.Errorf("s3 put object %s: %w", key, err)
	}
	return digest, size, nil
}

// PutProtected refreshes metadata before writing a CAS object while holding the same digest lock as BlobGC.
func (s *Store) PutProtected(ctx context.Context, db *postgres.DB, data []byte, contentType string) (string, int64, error) {
	digest := Digest(data)
	var size int64
	err := db.WithBlobLock(ctx, digest, func() error {
		if err := db.RegisterBlobMeta(ctx, digest, contentType, int64(len(data))); err != nil {
			return err
		}
		_, writtenSize, err := s.Put(ctx, data, contentType)
		size = writtenSize
		return err
	})
	if err != nil {
		return "", 0, err
	}
	return digest, size, nil
}

// Get streams the blob for the given SHA-256 hex digest. Caller must close the returned ReadCloser.
func (s *Store) Get(ctx context.Context, digest string) (io.ReadCloser, string, int64, error) {
	key := ObjectKey(digest)
	out, err := s.client.GetObject(ctx, &s3.GetObjectInput{
		Bucket: aws.String(s.bucket),
		Key:    aws.String(key),
	})
	if err != nil {
		return nil, "", 0, fmt.Errorf("s3 get object %s: %w", key, err)
	}
	contentType := "application/octet-stream"
	if out.ContentType != nil && *out.ContentType != "" {
		contentType = *out.ContentType
	}
	var size int64
	if out.ContentLength != nil {
		size = *out.ContentLength
	}
	return out.Body, contentType, size, nil
}

// GetBytes reads the entire blob for the given SHA-256 hex digest into memory.
func (s *Store) GetBytes(ctx context.Context, digest string) ([]byte, string, error) {
	rc, ct, _, err := s.Get(ctx, digest)
	if err != nil {
		return nil, "", err
	}
	defer func() { _ = rc.Close() }()
	data, err := io.ReadAll(rc)
	if err != nil {
		return nil, "", err
	}
	return data, ct, nil
}

// Delete removes the CAS object corresponding to digest. Missing objects are ignored.
func (s *Store) Delete(ctx context.Context, digest string) error {
	key := ObjectKey(digest)
	_, err := s.client.DeleteObject(ctx, &s3.DeleteObjectInput{
		Bucket: aws.String(s.bucket),
		Key:    aws.String(key),
	})
	if err != nil {
		if _, ok := errors.AsType[*types.NoSuchKey](err); ok {
			return nil
		}
		return fmt.Errorf("s3 delete object %s: %w", key, err)
	}
	return nil
}
