CREATE TABLE IF NOT EXISTS revisions (
 owner TEXT NOT NULL,
 version INTEGER NOT NULL,
 saved INTEGER NOT NULL,
 PRIMARY KEY (owner,version)
);
CREATE TABLE IF NOT EXISTS chunks (
 owner TEXT NOT NULL,
 version INTEGER NOT NULL,
 part INTEGER NOT NULL,
 payload TEXT NOT NULL,
 PRIMARY KEY(owner,version,part),
 FOREIGN KEY(owner,version) REFERENCES revisions(owner,version) ON DELETE CASCADE
);
