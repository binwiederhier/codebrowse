package main

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// serverInput records what a fake language server is sent.
type serverInput struct {
	bytes.Buffer
}

func (s *serverInput) Close() error {
	return nil // Nothing to release
}

func newFakeClient(ls *langServer, root string) (*lspClient, *serverInput) {
	in := &serverInput{}
	l := &lspClient{
		srv:      ls,
		root:     root,
		folders:  []string{root},
		in:       in,
		pending:  map[int64]chan *rpcMsg{},
		opened:   map[string]*openDoc{},
		progress: map[string]string{},
		ready:    make(chan struct{}),
		dead:     make(chan struct{}),
	}
	return l, in
}

func TestServerFor(t *testing.T) {
	tests := map[string]*langServer{
		"/p/main.go":             goServer,
		"/p/app/MainActivity.kt": kotlinServer,
		"/p/build.gradle.kts":    kotlinServer,
		"/p/Legacy.java":         nil,
		"/p/go.mod":              nil,
		"/p/README.md":           nil,
	}
	for path, want := range tests {
		if got := serverFor(path); got != want {
			t.Errorf("serverFor(%q) = %v, want %v", path, got, want)
		}
	}
}

func TestLanguageID(t *testing.T) {
	tests := map[string]string{
		"/p/main.go":          "go",
		"/p/go.mod":           "go.mod",
		"/p/go.work":          "go.work",
		"/p/go.sum":           "go.sum",
		"/p/Main.kt":          "kotlin",
		"/p/build.gradle.kts": "kotlin",
		"/p/README.md":        "",
	}
	for path, want := range tests {
		if got := languageID(path); got != want {
			t.Errorf("languageID(%q) = %q, want %q", path, got, want)
		}
	}
}

func TestLangServer_Watches(t *testing.T) {
	if !goServer.watches("/p/a.go") || !goServer.watches("/p/go.mod") || goServer.watches("/p/A.kt") {
		t.Errorf("gopls must watch Go sources and module files only")
	}
	if !kotlinServer.watches("/p/A.kt") || kotlinServer.watches("/p/a.go") || kotlinServer.watches("/p/go.mod") {
		t.Errorf("kotlin-lsp must watch Kotlin files only")
	}
}

// Each language server only hears about changes to the files of its language.
func TestNotifyChanges_RoutesByLanguage(t *testing.T) {
	root := t.TempDir()
	p := newProject(&projectConfig{ID: "p", Path: root}, nil)
	gopls, goIn := newFakeClient(goServer, root)
	kotlin, kotlinIn := newFakeClient(kotlinServer, root)
	p.lsp = map[string]*lspClient{"go": gopls, "kotlin": kotlin}
	st := fileStat{
		mtime: time.Now(),
		size:  1,
	}
	p.notifyChanges(map[string]fileStat{}, map[string]fileStat{"a.go": st, "go.mod": st, "app/Main.kt": st})

	if got := goIn.String(); !strings.Contains(got, "/a.go") || !strings.Contains(got, "/go.mod") || strings.Contains(got, "Main.kt") {
		t.Errorf("gopls was sent %s", got)
	}
	if got := kotlinIn.String(); !strings.Contains(got, "/app/Main.kt") || strings.Contains(got, "/a.go") || strings.Contains(got, "/go.mod") {
		t.Errorf("kotlin-lsp was sent %s", got)
	}
}

func TestNotifyChanges_SkipsServerWithoutChanges(t *testing.T) {
	root := t.TempDir()
	p := newProject(&projectConfig{ID: "p", Path: root}, nil)
	kotlin, kotlinIn := newFakeClient(kotlinServer, root)
	p.lsp = map[string]*lspClient{"kotlin": kotlin}
	st := fileStat{
		mtime: time.Now(),
		size:  1,
	}
	p.notifyChanges(map[string]fileStat{}, map[string]fileStat{"a.go": st})

	if kotlinIn.Len() != 0 {
		t.Errorf("kotlin-lsp was sent %s", kotlinIn.String())
	}
}

// The index must stat Kotlin files, or kotlin-lsp never hears that one changed on disk.
func TestIndex_TracksKotlinFiles(t *testing.T) {
	root := t.TempDir()
	for _, name := range []string{"Main.kt", "build.gradle.kts", "main.go", "notes.txt"} {
		if err := os.WriteFile(filepath.Join(root, name), []byte("x\n"), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	p := newProject(&projectConfig{ID: "p", Path: root}, nil)
	p.index()

	for _, name := range []string{"Main.kt", "build.gradle.kts", "main.go"} {
		if _, ok := p.stats[name]; !ok {
			t.Errorf("%s is not tracked", name)
		}
	}
	if _, ok := p.stats["notes.txt"]; ok {
		t.Errorf("notes.txt is tracked, but no language server reads it")
	}
}

func TestHandleStatus_ListsLanguageServers(t *testing.T) {
	s, mux, root := newTestServer(t)
	kotlin, _ := newFakeClient(kotlinServer, root)
	close(kotlin.ready)
	s.projects["p"].lsp = map[string]*lspClient{"kotlin": kotlin}

	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, httptest.NewRequest("GET", "/api/status?project=p", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("code = %d, body = %s", rec.Code, rec.Body)
	}
	var res struct {
		LSP map[string]string `json:"lsp"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &res); err != nil {
		t.Fatal(err)
	}
	if res.LSP["go"] != "stopped" || res.LSP["kotlin"] != "ready" {
		t.Errorf("lsp = %v, want go stopped and kotlin ready", res.LSP)
	}
}

// Without a language server for the file, the LSP endpoints answer empty instead of starting one.
func TestLSPEndpoints_UnknownLanguage(t *testing.T) {
	s, mux, root := newTestServer(t)
	path := filepath.Join(root, "Legacy.java")
	if err := os.WriteFile(path, []byte("class Legacy {}\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	for _, route := range []string{"semantic", "hints", "symbols", "highlights"} {
		rec := httptest.NewRecorder()
		mux.ServeHTTP(rec, httptest.NewRequest("GET", "/api/"+route+"?project=p&line=0&char=0&path="+path, nil))
		if rec.Code != http.StatusOK {
			t.Errorf("%s: code = %d, body = %s", route, rec.Code, rec.Body)
		}
	}
	if len(s.projects["p"].lsp) != 0 {
		t.Errorf("a language server was started: %v", s.projects["p"].lsp)
	}
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, httptest.NewRequest("GET", "/api/definition?project=p&line=0&char=0&path="+path, nil))
	if rec.Code != http.StatusBadRequest {
		t.Errorf("definition: code = %d, want 400", rec.Code)
	}
}

// kotlin-lsp answers "go to definition" on library code with a class file inside a jar, which
// cannot be opened like a file.
func TestParseLocations_SkipsNonFileURIs(t *testing.T) {
	s, _, root := newTestServer(t)
	raw := json.RawMessage(`[
		{"targetUri": "jar:///home/u/.gradle/caches/lib.jar!/a/B.class", "targetSelectionRange": {"start": {"line": 5, "character": 1}, "end": {"line": 5, "character": 4}}},
		{"uri": "file://` + root + `/Main.kt", "range": {"start": {"line": 2, "character": 4}, "end": {"line": 2, "character": 8}}}
	]`)
	locs := s.parseLocations(s.projects["p"], raw)
	if len(locs) != 1 || locs[0].Path != root+"/Main.kt" || locs[0].Line != 2 {
		t.Fatalf("locs = %+v, want only Main.kt", locs)
	}
}

func TestWorkspaceFolders(t *testing.T) {
	l, _ := newFakeClient(kotlinServer, "/p")
	l.folders = []string{"/p/ntfy/android", "/p/tools/gen"}
	got, err := json.Marshal(l.workspaceFolders())
	if err != nil {
		t.Fatal(err)
	}
	want := `[{"name":"android","uri":"file:///p/ntfy/android"},{"name":"gen","uri":"file:///p/tools/gen"}]`
	if string(got) != want {
		t.Errorf("workspaceFolders = %s, want %s", got, want)
	}
}
