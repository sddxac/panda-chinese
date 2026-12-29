package com.pandachinese.app;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.database.Cursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;

import java.io.File;
import java.io.FileNotFoundException;

/**
 * Serves backup JSON files from cacheDir/backups to the system share
 * sheet. Hand-rolled FileProvider equivalent (no AndroidX in this
 * build). Exported=false; access only via the URI permission granted
 * on the share intent. Only plain *.json names inside the backups
 * directory are served -- no path traversal.
 */
public class BackupProvider extends ContentProvider {
    static final String AUTHORITY = "com.pandachinese.app.backupprovider";

    @Override public boolean onCreate() { return true; }

    @Override
    public ParcelFileDescriptor openFile(Uri uri, String mode)
            throws FileNotFoundException {
        String name = uri.getLastPathSegment();
        if (name == null || !name.matches("[A-Za-z0-9._-]+\\.json") || name.contains("..")) {
            throw new FileNotFoundException("unknown file");
        }
        File dir = new File(getContext().getCacheDir(), "backups");
        File f = new File(dir, name);
        try {
            if (!f.getCanonicalPath().startsWith(dir.getCanonicalPath() + File.separator)) {
                throw new FileNotFoundException("outside backups dir");
            }
        } catch (java.io.IOException e) {
            throw new FileNotFoundException("unreadable");
        }
        if (!f.isFile()) throw new FileNotFoundException("no such backup");
        return ParcelFileDescriptor.open(f, ParcelFileDescriptor.MODE_READ_ONLY);
    }

    @Override public String getType(Uri uri) { return "application/json"; }

    @Override public Cursor query(Uri uri, String[] p, String s,
                                  String[] a, String o) { return null; }
    @Override public Uri insert(Uri uri, ContentValues v) { return null; }
    @Override public int delete(Uri uri, String s, String[] a) { return 0; }
    @Override public int update(Uri uri, ContentValues v, String s,
                                String[] a) { return 0; }
}
