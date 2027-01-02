CREATE TABLE telemetry_queue(
    day TEXT NOT NULL,
    kind TEXT NOT NULL,
    name TEXT NOT NULL,
    code TEXT NOT NULL,
    command TEXT NOT NULL,
    count INTEGER NOT NULL,
    PRIMARY KEY (day, kind, name, code, command)
);
