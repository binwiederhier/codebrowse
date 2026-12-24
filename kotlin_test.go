package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestKotlinEnv_InitScript(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("ANDROID_HOME", "/opt/sdk")
	t.Setenv("IJ_JAVA_OPTIONS", "-Xmx3g")
	p := newProject(&projectConfig{ID: "app", Path: t.TempDir()}, nil)

	env := kotlinEnv(p)
	script := filepath.Join(home, ".cache", "codebrowse", "kotlin", "app", "init.gradle")
	want := "IJ_JAVA_OPTIONS=-Xmx3g -Dcom.jetbrains.ls.imports.gradle.init.scripts=" + script
	if len(env) != 1 || env[0] != want {
		t.Fatalf("env = %v, want [%s]", env, want)
	}
	data, err := os.ReadFile(script)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(data), "enableUnitTest = false") {
		t.Errorf("init script = %s", data)
	}

	// kotlin-lsp deletes the script after the import, so every start writes it again
	if err := os.Remove(script); err != nil {
		t.Fatal(err)
	}
	kotlinEnv(p)
	if _, err := os.Stat(script); err != nil {
		t.Errorf("init script was not written again: %v", err)
	}
}

func TestKotlinEnv_AndroidHome(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("ANDROID_HOME", "")
	p := newProject(&projectConfig{ID: "app", Path: t.TempDir()}, nil)
	hasSDK := func(env []string) bool {
		for _, e := range env {
			if strings.HasPrefix(e, "ANDROID_HOME=") {
				return true
			}
		}
		return false
	}
	if env := kotlinEnv(p); hasSDK(env) {
		t.Errorf("env = %v, want no ANDROID_HOME without an SDK", env)
	}
	sdk := filepath.Join(home, "Android", "Sdk")
	if err := os.MkdirAll(sdk, 0o755); err != nil {
		t.Fatal(err)
	}
	if env := kotlinEnv(p); env[len(env)-1] != "ANDROID_HOME="+sdk {
		t.Errorf("env = %v, want ANDROID_HOME=%s", env, sdk)
	}
	t.Setenv("ANDROID_HOME", "/opt/sdk")
	if env := kotlinEnv(p); hasSDK(env) {
		t.Errorf("env = %v, want the existing ANDROID_HOME left alone", env)
	}
}

func TestGradleRoots(t *testing.T) {
	root := t.TempDir()
	files := []string{
		"ntfy/android/settings.gradle",
		"ntfy/android/buildSrc/settings.gradle", // Inside a Gradle project already
		"tools/gen/settings.gradle.kts",
		"ntfy/server/go.mod",
		".hidden/x/settings.gradle",
		"node_modules/y/settings.gradle",
		"a/b/c/d/e/settings.gradle", // Too deep
	}
	for _, f := range files {
		path := filepath.Join(root, f)
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, nil, 0o644); err != nil {
			t.Fatal(err)
		}
	}
	got := gradleRoots(root)
	want := []string{filepath.Join(root, "ntfy/android"), filepath.Join(root, "tools/gen")}
	if strings.Join(got, ",") != strings.Join(want, ",") {
		t.Errorf("gradleRoots = %v, want %v", got, want)
	}
}

func TestGradleRoots_ProjectRoot(t *testing.T) {
	root := t.TempDir()
	for _, f := range []string{"settings.gradle.kts", "app/build.gradle.kts"} {
		path := filepath.Join(root, f)
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, nil, 0o644); err != nil {
			t.Fatal(err)
		}
	}
	if got := gradleRoots(root); len(got) != 1 || got[0] != root {
		t.Errorf("gradleRoots = %v, want [%s]", got, root)
	}
}

// Without a Gradle project there is nothing to import; kotlin-lsp still gets the root.
func TestGradleRoots_None(t *testing.T) {
	root := t.TempDir()
	if got := gradleRoots(root); len(got) != 1 || got[0] != root {
		t.Errorf("gradleRoots = %v, want [%s]", got, root)
	}
}
