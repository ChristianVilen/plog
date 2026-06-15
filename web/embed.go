// Package web embeds the built frontend (web/dist) into the binary so
// plog ships as a single self-contained executable.
package web

import (
	"embed"
	"io/fs"
)

//go:embed all:dist
var dist embed.FS

// Assets returns the built frontend rooted at dist/ so it can be served
// directly at "/".
func Assets() fs.FS {
	sub, err := fs.Sub(dist, "dist")
	if err != nil {
		panic(err)
	}
	return sub
}
