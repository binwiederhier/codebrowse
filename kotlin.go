package main

import (
	"io/fs"
	"log/slog"
	"os"
	"path/filepath"
	"sort"
	"strings"
)

// kotlinInitScript is a Gradle init script for kotlin-lsp's project import. kotlin-lsp reads the
// source directories of every Android component, and for the test components of a project that
// uses KSP that fails the whole import ("Querying the mapped value of provider before task
// ':app:kspDebugUnitTestKotlin' has completed"). Without the test components the import works,
// at the cost of navigation inside test sources.
const kotlinInitScript = `allprojects {
    plugins.withId('com.android.base') {
        plugins.withId('com.google.devtools.ksp') {
            androidComponents {
                beforeVariants(selector().all()) { variant ->
                    variant.enableAndroidTest = false
                    variant.enableUnitTest = false
                }
            }
        }
    }
}
`

var kotlinServer = &langServer{
	lang:    "kotlin",
	name:    "kotlin-lsp",
	args:    []string{"--stdio"},
	dir:     ".local/bin",
	env:     kotlinEnv,
	folders: gradleRoots,
}

// kotlinEnv is the environment kotlin-lsp needs to import a Gradle project: the init script
// above, and the Android SDK if it is in its default place and not configured otherwise.
func kotlinEnv(p *project) []string {
	var env []string
	script := filepath.Join(os.Getenv("HOME"), ".cache", "codebrowse", "kotlin", p.cfg.ID, "init.gradle")
	if err := writeKotlinInitScript(script); err != nil {
		slog.Warn("cannot write the kotlin-lsp init script", "project", p.cfg.ID, "error", err)
	} else {
		opts := strings.TrimSpace(os.Getenv("IJ_JAVA_OPTIONS") + " -Dcom.jetbrains.ls.imports.gradle.init.scripts=" + script)
		env = append(env, "IJ_JAVA_OPTIONS="+opts)
	}
	if os.Getenv("ANDROID_HOME") == "" {
		sdk := filepath.Join(os.Getenv("HOME"), "Android", "Sdk")
		if fi, err := os.Stat(sdk); err == nil && fi.IsDir() {
			env = append(env, "ANDROID_HOME="+sdk)
		}
	}
	return env
}

// writeKotlinInitScript writes the init script before every start, since kotlin-lsp deletes
// the script once the import is done.
func writeKotlinInitScript(path string) error {
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return err
	}
	return os.WriteFile(path, []byte(kotlinInitScript), 0o644)
}

// gradleRoots returns the Gradle projects under root (directories with a settings.gradle or
// settings.gradle.kts), as workspace folders for kotlin-lsp. It only imports a build that sits
// at the top of a workspace folder, and a project root is often a directory of repos with the
// Gradle project a few levels down. Returns root itself if there is none.
func gradleRoots(root string) []string {
	var roots []string
	_ = filepath.WalkDir(root, func(path string, d fs.DirEntry, err error) error {
		if err != nil || !d.IsDir() {
			return nil
		}
		name := d.Name()
		depth := strings.Count(strings.TrimPrefix(path, root), string(filepath.Separator))
		if path != root && (alwaysSkip[name] || strings.HasPrefix(name, ".") || depth > 4) {
			return filepath.SkipDir
		}
		for _, f := range []string{"settings.gradle", "settings.gradle.kts"} {
			if _, err := os.Stat(filepath.Join(path, f)); err == nil {
				roots = append(roots, path)
				return filepath.SkipDir // Builds nested in a build (buildSrc, includes) belong to it
			}
		}
		return nil
	})
	if len(roots) == 0 {
		return []string{root}
	}
	sort.Strings(roots)
	return roots
}
