"""Offline tests of the signed mirror configuration and fail-closed installer."""
import os
import subprocess
import tempfile
import unittest
from pathlib import Path


SCRIPT = Path(__file__).with_name('install-image-dependencies.sh')


class ImageDependencyTests(unittest.TestCase):
    def run_script(self, directory, body, **env):
        return subprocess.run(
            ['bash', '-c', 'source "$1"; shift; ' + body, 'test', str(SCRIPT), str(directory)],
            env={**os.environ, **env}, capture_output=True, text=True, check=False,
        )

    def test_ubuntu_amd64_has_alternative_signed_https_archives(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder)
            result = self.run_script(path, 'configure_sources "$1" ubuntu noble amd64')
            self.assertEqual(result.returncode, 0, result.stderr)
            mirrors = (path / 'archive.txt').read_text().splitlines()
            self.assertGreaterEqual(len(mirrors), 3)
            self.assertTrue(all(m.startswith('https://') for m in mirrors))
            self.assertIn('azure.archive.ubuntu.com', mirrors[0])
            sources = (path / 'sources.list').read_text()
            self.assertEqual(sources.count('signed-by=/usr/share/keyrings/ubuntu-archive-keyring.gpg'), 3)
            self.assertIn('noble-security', sources)
            self.assertNotIn('trusted=yes', sources)

    def test_ubuntu_ports_and_debian_keep_correct_release_and_keyring(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder)
            result = self.run_script(path, 'configure_sources "$1" ubuntu noble arm64')
            self.assertEqual(result.returncode, 0, result.stderr)
            self.assertIn('ports.ubuntu.com/ubuntu-ports/', (path / 'archive.txt').read_text())
            result = self.run_script(path, 'configure_sources "$1" debian bookworm amd64')
            self.assertEqual(result.returncode, 0, result.stderr)
            sources = (path / 'sources.list').read_text()
            self.assertIn('bookworm-security', sources)
            self.assertIn('debian-archive-keyring.gpg', sources)
            self.assertNotIn('ubuntu', sources)
            self.assertIn('https://security.debian.org/debian-security/', (path / 'security.txt').read_text())
            result = self.run_script(path, 'configure_sources "$1" ubuntu unknown amd64')
            self.assertNotEqual(result.returncode, 0)

    def test_install_requires_successful_update_and_keeps_all_packages(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder)
            fake = path / 'apt-get'
            fake.write_text('#!/bin/sh\nprintf "%s\\n" "$*" >> "$APT_TEST_LOG"\n'
                            'case " $* " in *" update "*) exit "$APT_TEST_UPDATE";; esac\n')
            fake.chmod(0o755)
            log = path / 'apt.log'
            env = dict(PATH=str(path) + os.pathsep + os.environ['PATH'], APT_TEST_LOG=str(log))
            body = 'install_dependencies "$1" fonts-dejavu-core poppler-utils tesseract-ocr'
            result = self.run_script(path, body, APT_TEST_UPDATE='100', **env)
            self.assertEqual(result.returncode, 100)
            self.assertEqual(len(log.read_text().splitlines()), 1)
            self.assertIn('APT::Update::Error-Mode=any update', log.read_text())
            log.unlink()
            result = self.run_script(path, body, APT_TEST_UPDATE='0', **env)
            self.assertEqual(result.returncode, 0, result.stderr)
            calls = log.read_text().splitlines()
            self.assertEqual(len(calls), 2)
            self.assertIn('Acquire::https::Verify-Peer=true', calls[0])
            self.assertIn('Acquire::AllowInsecureRepositories=false', calls[1])
            self.assertIn('install -y --no-install-recommends fonts-dejavu-core poppler-utils tesseract-ocr', calls[1])


if __name__ == '__main__':
    unittest.main()
