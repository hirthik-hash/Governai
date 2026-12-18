# backend/tests/test_provisioning.py

"""Phase 8: checking an organisation file, generating passwords, and adding people to a real database."""

import json

import pytest

from data.seed_data import Sensitivity
from database.directory import DatabaseDirectory
from provisioning import SpecError, apply_spec, existing_user_ids, generate_password, parse_spec
from tests.provisioning_support import EXAMPLE_FILE, api_role_of, base_org, make_runtime

GOOD_PASSWORD = "Correct-Horse-Battery-9"


@pytest.fixture
def runtime():
    return make_runtime()


def problems_for(data):
    with pytest.raises(SpecError) as info:
        parse_spec(data)
    return info.value.problems


def apply(runtime, data, passwords=None):
    return apply_spec(parse_spec(data), session_factory=runtime.session_factory, auth_service=runtime.auth_service, passwords=passwords)


class TestParsing:

    def test_a_valid_file_parses(self):
        spec = parse_spec(base_org())

        assert [user.id for user in spec.users] == ["ada", "ben", "chloe"]
        assert [resource.id for resource in spec.resources] == ["handbook"]
        assert spec.admin_ids == frozenset({"ada"})
        chloe = spec.users[2]
        assert (chloe.reports_to, chloe.clearance_level, chloe.is_blacklisted) == ("ben", 1, False)
        assert spec.users[0].reports_to == ""
        assert spec.resources[0].sensitivity is Sensitivity.PUBLIC

    def test_the_shipped_example_file_is_valid(self):
        spec = parse_spec(json.loads(EXAMPLE_FILE.read_text(encoding="utf-8")))

        assert len(spec.users) == 4
        assert len(spec.resources) == 4
        assert spec.admin_ids == frozenset({"ada"})

    @pytest.mark.parametrize("data", [[], "text", 5])
    def test_the_file_must_be_an_object(self, data):
        assert any("JSON object" in problem for problem in problems_for(data))

    def test_unknown_top_level_keys_are_refused(self):
        data = base_org()
        data["extra"] = 1

        assert any("unknown top-level keys" in problem for problem in problems_for(data))

    def test_missing_user_fields_are_named(self):
        data = base_org()
        del data["users"][0]["department"]

        assert any("missing" in problem and "department" in problem for problem in problems_for(data))

    def test_unknown_user_keys_are_refused(self):
        data = base_org()
        data["users"][0]["salary"] = 5

        assert any("unknown keys" in problem and "salary" in problem for problem in problems_for(data))

    @pytest.mark.parametrize("bad", ["", "has space", "-leading", "x" * 65, "a/b"])
    def test_bad_identifiers_are_refused(self, bad):
        data = base_org()
        data["users"][0]["id"] = bad

        assert any("users[0].id" in problem for problem in problems_for(data))

    @pytest.mark.parametrize("bad", [-1, 6, "3", True, 2.5])
    def test_clearance_must_be_a_whole_number_from_0_to_5(self, bad):
        data = base_org()
        data["users"][1]["clearance_level"] = bad

        assert any("clearance_level" in problem for problem in problems_for(data))

    def test_flags_must_be_true_or_false(self):
        data = base_org()
        data["users"][0]["is_blacklisted"] = "yes"

        assert any("is_blacklisted" in problem for problem in problems_for(data))

    def test_duplicate_user_ids_are_refused(self):
        data = base_org()
        data["users"].append(dict(data["users"][0]))

        assert any("more than once" in problem for problem in problems_for(data))

    def test_a_reporting_loop_is_refused(self):
        data = base_org()
        data["users"][0]["reports_to"] = "chloe"   # ada -> chloe -> ben -> ada

        assert any("loops" in problem for problem in problems_for(data))

    def test_nobody_may_report_to_themselves(self):
        data = base_org()
        data["users"][0]["reports_to"] = "ada"

        assert any("themselves" in problem for problem in problems_for(data))

    def test_an_unknown_sensitivity_lists_the_allowed_values(self):
        data = base_org()
        data["resources"][0]["sensitivity"] = "secret"

        assert any("top_secret" in problem and "public" in problem for problem in problems_for(data))

    def test_text_fields_have_a_length_limit(self):
        data = base_org()
        data["users"][0]["name"] = "x" * 101

        assert any("longer than" in problem for problem in problems_for(data))

    def test_every_problem_is_reported_not_just_the_first(self):
        data = base_org()
        data["users"][0]["clearance_level"] = 9
        data["users"][1]["id"] = "bad id"
        data["resources"][0]["sensitivity"] = "secret"

        assert len(problems_for(data)) >= 3


class TestPasswords:

    def test_generated_passwords_mix_character_kinds_and_avoid_look_alikes(self):
        for _ in range(50):
            password = generate_password()

            assert len(password) == 20
            assert any(c.islower() for c in password)
            assert any(c.isupper() for c in password)
            assert any(c.isdigit() for c in password)
            assert any(c in "-_" for c in password)
            assert not any(c in "lo01IO" for c in password)

    def test_generated_passwords_differ(self):
        assert len({generate_password() for _ in range(20)}) == 20

    def test_a_short_length_is_refused(self):
        with pytest.raises(ValueError):
            generate_password(8)


class TestApplying:

    def test_users_resources_and_administrators_are_created(self, runtime):
        result = apply(runtime, base_org())

        assert result.users_created == ["ada", "ben", "chloe"]
        assert result.resources_created == ["handbook"]
        assert result.admins_set == ["ada"]
        assert result.warnings == []
        directory = DatabaseDirectory(runtime.session_factory)
        assert directory.get_user("chloe").reports_to == "ben"
        assert directory.get_resource("handbook").sensitivity is Sensitivity.PUBLIC
        assert api_role_of(runtime, "ada") == "admin"
        assert api_role_of(runtime, "ben") == "user"

    def test_running_it_again_changes_nothing(self, runtime):
        apply(runtime, base_org())

        again = apply(runtime, base_org())

        assert again.users_created == [] and again.resources_created == [] and again.admins_set == []
        assert again.users_skipped == ["ada", "ben", "chloe"]
        assert again.resources_skipped == ["handbook"]

    def test_a_manager_that_does_not_exist_is_refused_and_nothing_is_written(self, runtime):
        data = base_org()
        data["users"][2]["reports_to"] = "nobody"

        with pytest.raises(SpecError) as info:
            apply(runtime, data)

        assert any("nobody" in problem for problem in info.value.problems)
        assert existing_user_ids(runtime.session_factory) == set()

    def test_a_manager_may_already_be_in_the_database(self, runtime):
        first = base_org()
        first["users"] = first["users"][:2]
        apply(runtime, first)
        second = {"users": [base_org()["users"][2]]}   # chloe reports to ben, who is already there

        result = apply(runtime, second)

        assert result.users_created == ["chloe"]

    def test_passwords_let_people_sign_in(self, runtime):
        result = apply(runtime, base_org(), passwords={"ada": GOOD_PASSWORD})

        assert result.passwords_set == ["ada"]
        assert runtime.auth_service.login("ada", GOOD_PASSWORD) is not None

    def test_people_without_a_password_cannot_sign_in(self, runtime):
        apply(runtime, base_org())

        with pytest.raises(Exception):
            runtime.auth_service.login("ben", GOOD_PASSWORD)

    def test_an_existing_user_is_not_promoted_by_the_file(self, runtime):
        first = base_org()
        first["users"][0]["admin"] = False
        apply(runtime, first)

        again = apply(runtime, base_org())   # now the file says ada is an administrator

        assert again.admins_set == []
        assert api_role_of(runtime, "ada") == "user"

    def test_the_blacklist_flag_is_kept(self, runtime):
        data = base_org()
        data["users"][2]["is_blacklisted"] = True

        apply(runtime, data)

        assert DatabaseDirectory(runtime.session_factory).get_user("chloe").is_blacklisted is True

    def test_a_warning_says_when_nobody_can_administer(self, runtime):
        data = base_org()
        data["users"][0]["admin"] = False

        result = apply(runtime, data)

        assert any("administrator" in warning for warning in result.warnings)

    def test_a_password_for_an_unknown_user_is_refused(self, runtime):
        with pytest.raises(SpecError) as info:
            apply(runtime, base_org(), passwords={"ghost": GOOD_PASSWORD})

        assert any("ghost" in problem for problem in info.value.problems)