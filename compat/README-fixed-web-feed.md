# Fixed VoceChat web preview feed

`webclient_url = "https://github.com/doa2011/vocechat-desktop/releases/download/web-quick-reply"`

This is the rolling preview channel for the VoceChat Docker server. Initial content is byte-for-byte identical to the published `web-quick-reply-0.9.125-test2` web archive. The versioned release remains an independent rollback target. This channel does not update the Windows installer or the Docker image.

Future promotions: first publish and verify a distinct versioned release with the ZIP, checksum marker, and corresponding source. Promote only that verified archive to the fixed channel after approval; do not move the fixed tag or use repository-wide `latest`. Update the ZIP before the MD5 marker; verify anonymous download and the archived source/digests, and keep the versioned release for rollback. The bootstrap workflow intentionally never overwrites any existing release assets.
