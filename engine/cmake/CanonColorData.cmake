# Canon ColorData 66 shares the 3778-word length with version 48, but uses
# ColorData12 WB tables and black/white offsets. Keep pinned vendor trees
# untouched and compile generated metadata/colour copies in both decoders.
# Offsets and the preliminary R6 III matrix (same as C50) are from LibRaw:
# https://github.com/LibRaw/LibRaw/commit/a9a14b1970d188c25dade81f8326ff00a6e33649
# Adapted independently from SpektraLab Windows_Linux PR #99 (7cf4f188).
function(spk_canon_colordata sources_var source_root decoder)
    set(source "${source_root}/src/metadata/canon.cpp")
    set_property(DIRECTORY APPEND PROPERTY CMAKE_CONFIGURE_DEPENDS "${source}")
    file(READ "${source}" code)
    string(REGEX MATCHALL "    case 3778:" anchors "${code}")
    list(LENGTH anchors anchor_count)
    if(NOT anchor_count EQUAL 1)
        message(FATAL_ERROR "Review Canon ColorData compatibility patch for ${decoder}")
    endif()
    string(REGEX MATCH "    case 3778:[^\n]*\n" anchor "${code}")
    set(fix [=[
      // ColorData 48 and 66 share a length; inspect the record version.
      // Handle 66 before reading any legacy preset tables. Candidate 65
      // and all other versions retain their original branch below.
      if (len == 3778)
      {
        const INT64 position = ftell(ifp);
        fseek(ifp, save1, SEEK_SET);
        const unsigned version = get2();
        fseek(ifp, position, SEEK_SET);
        if (version == 66)
        {
          imCanon.ColorDataVer = 12;
          fseek(ifp, save1, SEEK_SET);
          AsShot_Auto_MeasuredWB(0x0069);
          fseek(ifp, save1 + ((0x006d+0x0001) << 1), SEEK_SET);
          Canon_WBpresets(2, 2);
          fseek(ifp, save1 + ((0x0069+0x00d7) << 1), SEEK_SET);
          Canon_WBCTpresets(0);
          offsetChannelBlackLevel2 = save1 + ((0x0069+0x0116) << 1);
          offsetChannelBlackLevel  = save1 + ((0x0069+0x0227) << 1);
          offsetWhiteLevels        = save1 + ((0x0069+0x022b) << 1);
          break;
        }
      }

]=])
    string(REPLACE "${anchor}" "${anchor}${fix}" code "${code}")
    # canon.cpp's relative include needs the pinned source's own internals.
    string(REPLACE "../../internal/" "${source_root}/internal/" code "${code}")
    set(output "${CMAKE_CURRENT_BINARY_DIR}/generated/${decoder}/canon.cpp")
    file(CONFIGURE OUTPUT "${output}" CONTENT "${code}" @ONLY)
    set(sources "${${sources_var}}")
    list(REMOVE_ITEM sources "${source}")
    list(APPEND sources "${output}")

    set(source "${source_root}/src/tables/colordata.cpp")
    set_property(DIRECTORY APPEND PROPERTY CMAKE_CONFIGURE_DEPENDS "${source}")
    file(READ "${source}" code)
    string(REGEX MATCHALL "[ \t]*\\{ LIBRAW_CAMERAMAKER_Canon, \"EOS R6 Mark II\", 0, 0," anchors "${code}")
    list(LENGTH anchors anchor_count)
    string(FIND "${code}" "\"EOS R6 Mark III\"" existing)
    if(NOT anchor_count EQUAL 1 OR NOT existing EQUAL -1)
        message(FATAL_ERROR "Review EOS R6 Mark III colour matrix patch for ${decoder}")
    endif()
    list(GET anchors 0 anchor)
    # LibRaw uses prefix matching: Mark III must precede the Mark II entry.
    set(fix [=[
    { LIBRAW_CAMERAMAKER_Canon, "EOS R6 Mark III", 0, 0,
      { 8309, -1786, -1095, -4851, 12736, 2353, -956, 1911, 5534 } }, // upstream preliminary
]=])
    string(REPLACE "${anchor}" "${fix}${anchor}" code "${code}")
    string(REPLACE "../../internal/" "${source_root}/internal/" code "${code}")
    set(output "${CMAKE_CURRENT_BINARY_DIR}/generated/${decoder}/colordata.cpp")
    file(CONFIGURE OUTPUT "${output}" CONTENT "${code}" @ONLY)
    list(REMOVE_ITEM sources "${source}")
    list(APPEND sources "${output}")
    set(${sources_var} "${sources}" PARENT_SCOPE)
endfunction()
